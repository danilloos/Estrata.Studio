/**
 * Pontos de material da home de obras (T-212, SPECS §Home-Obras §15):
 * furos de sondagem, jazidas, pedreiras e usinas de asfalto.
 * Funções puras — filtro, contagem, GeoJSON, enquadramento, estado na URL e regra do "Abrir".
 */
import { semAcento } from "../format";
import type { FiltroEscolha } from "./escolha";

export const CAMADAS = ["furos", "jazidas", "pedreiras", "usinas"] as const;
export type CamadaId = (typeof CAMADAS)[number];
export const CAMADA_LABEL: Record<CamadaId, string> = {
  furos: "Furos de sondagem", jazidas: "Jazidas", pedreiras: "Pedreiras", usinas: "Usinas de asfalto",
};
export const CAMADA_ICONE: Record<CamadaId, string> = {
  furos: "furo", jazidas: "jazida", pedreiras: "pedreira", usinas: "usina",
};
export type Vista = "obras" | "materiais";
export const SEM_ANALISE = "sem_analise";

export interface PontoMaterial {
  id: string; camada: CamadaId;
  titulo: string; codigo: string | null; detalhe: string | null;
  rodovia: string | null; km: number | null;
  /** [lng, lat]; null = sem localização (fica na lista, fora do mapa). */
  coord: [number, number] | null;
  projeto_id: string | null;
  obra_id: string | null;
  furo_tipo: string | null; furo_status: string | null; furo_origem: string | null;
  /** `status_tecnico` da análise mais recente ou `SEM_ANALISE` (jazidas/pedreiras). */
  jazida_status: string | null;
  jazida_conf: string | null;
}
export interface FiltroPontos {
  camadas: CamadaId[];
  furoTipos: string[]; furoStatus: string[]; furoOrigens: string[];
  jazidaStatus: string[]; jazidaConf: string[];
}
export const FILTRO_PONTOS_PADRAO: FiltroPontos = {
  camadas: [...CAMADAS], furoTipos: [], furoStatus: [], furoOrigens: [], jazidaStatus: [], jazidaConf: [],
};

type FiltroGeral = Pick<FiltroEscolha, "concessao" | "rodovia" | "kmDe" | "kmAte" | "q">;

const aceita = (lista: readonly string[], valor: string | null) => lista.length === 0 || (valor !== null && lista.includes(valor));

function kmPassa(km: number | null, g: FiltroGeral): boolean {
  if (km === null || (g.kmDe === null && g.kmAte === null)) return true;
  const de = g.kmDe ?? -Infinity;
  const ate = g.kmAte ?? Infinity;
  const [min, max] = de <= ate ? [de, ate] : [ate, de];
  return km >= min && km <= max;
}

function passaGeral(p: PontoMaterial, g: FiltroGeral, q: string): boolean {
  if (g.concessao && p.projeto_id !== null && p.projeto_id !== g.concessao) return false;
  if (g.rodovia && p.rodovia !== null && p.rodovia !== g.rodovia) return false;
  if (!kmPassa(p.km, g)) return false;
  return !q || semAcento(`${p.titulo} ${p.codigo ?? ""}`).includes(q);
}

function passaDaCamada(p: PontoMaterial, f: FiltroPontos): boolean {
  if (p.camada === "furos") {
    return aceita(f.furoTipos, p.furo_tipo) && aceita(f.furoStatus, p.furo_status) && aceita(f.furoOrigens, p.furo_origem);
  }
  if (p.camada === "jazidas" || p.camada === "pedreiras") {
    return aceita(f.jazidaStatus, p.jazida_status) && aceita(f.jazidaConf, p.jazida_conf);
  }
  return true;
}

/** Filtro geral (só onde o ponto tem o dado) + filtros da camada; OU dentro da lista, E entre listas. */
export function filtrarPontos(pontos: readonly PontoMaterial[], geral: FiltroGeral, f: FiltroPontos): PontoMaterial[] {
  const q = semAcento(geral.q.trim());
  return pontos.filter((p) => f.camadas.includes(p.camada) && passaGeral(p, geral, q) && passaDaCamada(p, f));
}

export function contarPorCamada(pontos: readonly PontoMaterial[]): Record<CamadaId, number> {
  const n: Record<CamadaId, number> = { furos: 0, jazidas: 0, pedreiras: 0, usinas: 0 };
  for (const p of pontos) n[p.camada] += 1;
  return n;
}

export function pontosParaGeoJson(pontos: readonly PontoMaterial[]): GeoJSON.FeatureCollection {
  const features: GeoJSON.Feature[] = [];
  for (const p of pontos) {
    if (!p.coord) continue;
    features.push({
      type: "Feature",
      properties: { pontoId: p.id, camada: p.camada, icone: CAMADA_ICONE[p.camada] },
      geometry: { type: "Point", coordinates: p.coord },
    });
  }
  return { type: "FeatureCollection", features };
}

export function enquadramentoPontos(pontos: readonly PontoMaterial[]): [[number, number], [number, number]] | null {
  let minLng = Infinity, minLat = Infinity, maxLng = -Infinity, maxLat = -Infinity;
  for (const p of pontos) {
    if (!p.coord) continue;
    const [lng, lat] = p.coord;
    if (lng < minLng) minLng = lng;
    if (lng > maxLng) maxLng = lng;
    if (lat < minLat) minLat = lat;
    if (lat > maxLat) maxLat = lat;
  }
  return minLng === Infinity ? null : [[minLng, minLat], [maxLng, maxLat]];
}

export interface ValoresPermitidos {
  furoTipos: readonly string[]; furoStatus: readonly string[]; furoOrigens: readonly string[];
  jazidaStatus: readonly string[]; jazidaConf: readonly string[];
}

/** Listas por chave da URL, na ordem de escrita. */
const LISTAS = [
  ["furo_tipo", "furoTipos"], ["furo_status", "furoStatus"], ["furo_origem", "furoOrigens"],
  ["jazida_status", "jazidaStatus"], ["jazida_conf", "jazidaConf"],
] as const;
const CHAVES_URL = ["vista", "camadas", ...LISTAS.map(([k]) => k)];

export function vistaDeParams(p: URLSearchParams): Vista {
  return p.get("vista") === "materiais" ? "materiais" : "obras";
}

const lista = (raw: string | null) => (raw ?? "").split(",").filter(Boolean);

function camadasDeParam(raw: string | null): CamadaId[] {
  if (raw === null) return [...CAMADAS];
  if (raw === "") return [];
  const ok = CAMADAS.filter((c) => lista(raw).includes(c));
  return ok.length > 0 ? ok : [...CAMADAS];
}

export function filtroPontosDeParams(p: URLSearchParams, ok: ValoresPermitidos): FiltroPontos {
  const f: FiltroPontos = { ...FILTRO_PONTOS_PADRAO, camadas: camadasDeParam(p.get("camadas")) };
  for (const [chave, campo] of LISTAS) f[campo] = lista(p.get(chave)).filter((v) => ok[campo].includes(v));
  return f;
}

/** Apaga as sete chaves e escreve só o que difere do padrão; em "obras" não escreve nenhuma. Muta e devolve `p`. */
export function aplicarParamsDePontos(p: URLSearchParams, vista: Vista, f: FiltroPontos): URLSearchParams {
  for (const k of CHAVES_URL) p.delete(k);
  if (vista === "obras") return p;
  p.set("vista", "materiais");
  const camadas = CAMADAS.filter((c) => f.camadas.includes(c));
  if (camadas.length !== CAMADAS.length) p.set("camadas", camadas.join(","));
  for (const [chave, campo] of LISTAS) if (f[campo].length > 0) p.set(chave, f[campo].join(","));
  return p;
}

export type AcaoAbrir =
  | { tipo: "link"; href: string; rotulo?: string }
  | { tipo: "entrar"; obraId: string; href: string }
  | { tipo: "sem_obra" };

/** Usina entra na obra dela; furo abre a sondagem sempre (vale pela concessão, DECISÃO-128); jazida/pedreira com qualquer obra ativa. */
export function acaoAbrir(p: PontoMaterial, obraAtiva: { id: string; projeto_id: string } | null): AcaoAbrir {
  if (p.camada === "usinas") {
    return p.obra_id ? { tipo: "entrar", obraId: p.obra_id, href: `/usinas/${p.id}` } : { tipo: "sem_obra" };
  }
  if (p.camada === "furos") {
    return { tipo: "link", href: `/sondagens/${p.id}`, rotulo: "Abrir sondagem" };
  }
  return obraAtiva ? { tipo: "link", href: `/jazidas/${p.id}` } : { tipo: "sem_obra" };
}
