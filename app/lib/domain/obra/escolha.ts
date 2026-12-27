/**
 * Escolha de obra em dashboard com mapa (T-207, SPECS §Home-Obras).
 * Funções puras — filtro, contagem, GeoJSON, enquadramento e estado na URL.
 */
import { parseNumeroPtBr } from "@/lib/form/parse-form-value";
import { semAcento } from "../format";
import { estiloDaFaixa, type LadoPistaNova } from "./estilo_linha";
import { TIPO_ACESSOS } from "../malha/tipos_obra";
import { iconeDe } from "./icones";
import type { LocalizacaoAcesso } from "./localizacao";

export type SituacaoObra = "ativo" | "pausado" | "encerrado";
export const SITUACOES: readonly SituacaoObra[] = ["ativo", "pausado", "encerrado"];
export const SITUACAO_LABEL: Record<SituacaoObra, string> = {
  ativo: "Ativa", pausado: "Pausada", encerrado: "Encerrada",
};

export interface FaixaEscolha {
  id: string; rodovia: string; km_inicial: number; km_final: number;
  sentido: string | null; linha: [number, number][] | null;
}
export interface ObraEscolha {
  id: string; nome: string; codigo: string | null; role: string;
  situacao: SituacaoObra; projeto_id: string; projeto_nome: string;
  ponto: [number, number] | null; faixas: FaixaEscolha[];
  /** Rótulo do tipo da obra (catálogo PER ou tipo do cliente); null = sem tipo. */
  tipo_rotulo: string | null;
  /** Tipo detalhado (mig 0239): texto livre, só para mostrar. */
  tipo_detalhe?: string | null;
  /** Chave do catálogo `TIPOS_OBRA` (`obra.tipo_catalogo`); null = tipo do cliente ou sem tipo (T-212). */
  tipo_chave: string | null;
  /** Obra principal do(s) TH(s) da 1ª faixa (`obra.th_principal`, T-211); ausente/null = sem. */
  th_principal?: string | null;
  /** Lote (`obra.lote_concessao_id`); ausente/null = sem lote (T-281). */
  lote_id?: string | null;
  /** Trecho homogêneo da obra (`obra.trecho_homogeneo_id`); null = fora de TH ou atravessa vários (T-281). */
  th_id?: string | null;
  /** Obra principal quando a obra é um acesso (`obra.obra_principal_id`) (T-281). */
  principal_id?: string | null;
  /** Lado da pista nova numa duplicação, relativo ao km crescente; null = não informado (T-281). */
  lado_pista_nova?: LadoPistaNova | null;
  /** Estado da localização do acesso (`obra.localizacao_estado`); null/ausente = não é acesso ou coluna ainda não existe (T-282). */
  localizacao?: LocalizacaoAcesso | null;
}
export interface FiltroEscolha {
  situacoes: SituacaoObra[]; concessao: string | null;
  rodovia: string | null; kmDe: number | null; kmAte: number | null; q: string;
  /** Tokens de tipo (`tokenTipo`); [] = sem restrição (T-212). */
  tipos: string[];
}
export const FILTRO_PADRAO: FiltroEscolha = {
  situacoes: ["ativo", "pausado"], concessao: null, rodovia: null, kmDe: null, kmAte: null, q: "", tipos: [],
};

export const SEM_TIPO = "sem_tipo";

/** Token do tipo da obra para filtro e contagem: chave do catálogo, `cliente:<rótulo>` ou `SEM_TIPO`. */
export function tokenTipo(o: Pick<ObraEscolha, "tipo_chave" | "tipo_rotulo">): string {
  return o.tipo_chave ?? (o.tipo_rotulo ? `cliente:${o.tipo_rotulo}` : SEM_TIPO);
}

export function normalizarSituacao(raw: unknown): SituacaoObra {
  return SITUACOES.includes(raw as SituacaoObra) ? (raw as SituacaoObra) : "encerrado";
}


function faixaPassa(fx: FaixaEscolha, f: FiltroEscolha): boolean {
  if (f.rodovia && fx.rodovia !== f.rodovia) return false;
  if (f.kmDe === null && f.kmAte === null) return true;
  const de = f.kmDe ?? -Infinity;
  const ate = f.kmAte ?? Infinity;
  const [min, max] = de <= ate ? [de, ate] : [ate, de];
  return fx.km_final >= min && fx.km_inicial <= max;
}

export function filtrarObras(obras: readonly ObraEscolha[], f: FiltroEscolha): ObraEscolha[] {
  const q = semAcento(f.q.trim());
  const filtraFaixa = f.rodovia !== null || f.kmDe !== null || f.kmAte !== null;
  return obras.filter((o) => {
    if (!f.situacoes.includes(o.situacao)) return false;
    if (f.concessao && o.projeto_id !== f.concessao) return false;
    if (filtraFaixa && !o.faixas.some((fx) => faixaPassa(fx, f))) return false;
    if (f.tipos.length > 0 && !f.tipos.includes(tokenTipo(o))) return false;
    if (q && !semAcento(`${o.nome} ${o.codigo ?? ""}`).includes(q)) return false;
    return true;
  });
}

export function contarPorSituacao(obras: readonly ObraEscolha[]): Record<SituacaoObra, number> {
  const n: Record<SituacaoObra, number> = { ativo: 0, pausado: 0, encerrado: 0 };
  for (const o of obras) n[o.situacao] += 1;
  return n;
}

export function contarPorTipoToken(obras: readonly ObraEscolha[]): { token: string; rotulo: string; n: number }[] {
  const porToken = new Map<string, { token: string; rotulo: string; n: number }>();
  for (const o of obras) {
    const token = tokenTipo(o);
    const atual = porToken.get(token);
    if (atual) atual.n += 1;
    else porToken.set(token, { token, rotulo: o.tipo_rotulo ?? "Sem tipo", n: 1 });
  }
  return [...porToken.values()].sort((a, b) => b.n - a.n || a.rotulo.localeCompare(b.rotulo, "pt-BR"));
}

const linhasDe = (o: Pick<ObraEscolha, "faixas">) => o.faixas.flatMap((fx) => (fx.linha && fx.linha.length >= 2 ? [fx.linha] : []));

export function temLocalizacao(o: Pick<ObraEscolha, "faixas" | "ponto">): boolean {
  return linhasDe(o).length > 0 || o.ponto !== null;
}

/** Onde fica o ícone da obra: vértice do meio da 1ª linha; senão o ponto; senão null. */
export function pontoMarcador(o: Pick<ObraEscolha, "faixas" | "ponto">): [number, number] | null {
  const linha = linhasDe(o)[0];
  if (linha) return linha[Math.floor(linha.length / 2)];
  return o.ponto;
}

export function obrasParaGeoJson(obras: readonly ObraEscolha[]): GeoJSON.FeatureCollection {
  const features: GeoJSON.Feature[] = [];
  for (const o of obras) {
    // T-282: só acesso leva `provisoria`; a expressão do mapa trata ausente como confirmada.
    const properties = {
      obraId: o.id, situacao: o.situacao,
      ...(o.tipo_chave === TIPO_ACESSOS ? { provisoria: o.localizacao === "provisoria" } : {}),
    };
    for (const fx of o.faixas) {
      if (!fx.linha || fx.linha.length < 2) continue;
      for (const e of estiloDaFaixa(o.tipo_chave, fx.sentido, fx.linha, o.lado_pista_nova ?? null)) {
        features.push({
          type: "Feature",
          properties: { ...properties, lado: e.lado, largura: e.largura, tracejada: e.tracejada, ladoInformado: e.ladoInformado },
          geometry: { type: "LineString", coordinates: fx.linha },
        });
      }
    }
    const marcador = pontoMarcador(o);
    if (marcador) {
      features.push({
        type: "Feature",
        properties: { ...properties, icone: iconeDe(o.tipo_chave), marcador: true },
        geometry: { type: "Point", coordinates: marcador },
      });
    }
  }
  return { type: "FeatureCollection", features };
}

export function enquadramento(obras: readonly ObraEscolha[]): [[number, number], [number, number]] | null {
  const pts = obras.flatMap((o) => {
    const linhas = linhasDe(o).flat();
    return linhas.length > 0 ? linhas : o.ponto ? [o.ponto] : [];
  });
  if (pts.length === 0) return null;
  let minLng = Infinity, minLat = Infinity, maxLng = -Infinity, maxLat = -Infinity;
  for (const [lng, lat] of pts) {
    if (lng < minLng) minLng = lng;
    if (lng > maxLng) maxLng = lng;
    if (lat < minLat) minLat = lat;
    if (lat > maxLat) maxLat = lat;
  }
  return [[minLng, minLat], [maxLng, maxLat]];
}

function kmDeParam(raw: string | null): number | null {
  if (!raw) return null;
  const n = parseNumeroPtBr(raw);
  return n === null || Number.isNaN(n) ? null : n;
}

export function filtroDeParams(p: URLSearchParams): FiltroEscolha {
  const sit = p.get("situacao");
  return {
    situacoes: sit === null
      ? [...FILTRO_PADRAO.situacoes]
      : SITUACOES.filter((s) => sit.split(",").includes(s)),
    concessao: p.get("concessao") || null,
    rodovia: p.get("rodovia") || null,
    kmDe: kmDeParam(p.get("km_de")),
    kmAte: kmDeParam(p.get("km_ate")),
    q: p.get("q") ?? "",
    tipos: (p.get("tipo") ?? "").split(",").filter(Boolean),
  };
}

export function filtroParaParams(f: FiltroEscolha): URLSearchParams {
  const p = new URLSearchParams();
  const sit = SITUACOES.filter((s) => f.situacoes.includes(s)).join(",");
  if (sit !== FILTRO_PADRAO.situacoes.join(",")) p.set("situacao", sit);
  if (f.concessao) p.set("concessao", f.concessao);
  if (f.rodovia) p.set("rodovia", f.rodovia);
  if (f.kmDe !== null) p.set("km_de", String(f.kmDe));
  if (f.kmAte !== null) p.set("km_ate", String(f.kmAte));
  if (f.q.trim()) p.set("q", f.q.trim());
  if (f.tipos.length > 0) p.set("tipo", f.tipos.join(","));
  return p;
}

const DESTINOS_QUE_VOLTAM_AO_SELETOR = ["/obras", "/login"];

const temControle = (s: string) => [...s].some((c) => c.charCodeAt(0) < 32 || c.charCodeAt(0) === 127);
const ORIGEM_FICTICIA = "http://x";

/** Só caminho interno do app: o parser de URL descarta tab/CR/LF, então "/<TAB>/evil" viraria "//evil". */
function mesmaOrigem(raw: string): boolean {
  try {
    return new URL(raw, ORIGEM_FICTICIA).origin === ORIGEM_FICTICIA;
  } catch {
    return false;
  }
}

export function proximoCaminhoSeguro(raw: string | null | undefined): string {
  if (!raw || !raw.startsWith("/") || raw.startsWith("//") || raw.includes("\\")) return "/home";
  if (temControle(raw) || !mesmaOrigem(raw)) return "/home";
  if (DESTINOS_QUE_VOLTAM_AO_SELETOR.some((d) => raw === d || raw.startsWith(`${d}?`) || raw.startsWith(`${d}/`) || raw.startsWith(`${d}#`))) return "/home";
  return raw;
}
