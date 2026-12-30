/**
 * Estrutura do pavimento ao longo da via, a partir das janelas (sondagem tipo pavimento) e dos
 * testemunhos (tipo testemunho). Função pura: sem SQL, sem tela. Quem desenha o perfil usa o resultado.
 *
 * Regras:
 * - Grupo = concessão + rodovia + via (principal/marginal/alça) + pista ou acostamento + sentido.
 *   Em pista simples, o grupo da pista ignora o sentido. Acostamento esquerdo e direito são grupos
 *   separados e sempre levam o sentido (premissa a conferir com o dono).
 * - Assinatura = função + material de cada camada, sem o subleito. Assinaturas iguais entre duas janelas
 *   seguidas dão uma transição linear estimada; diferentes dão "mudança de estrutura" com o motivo.
 * - Dois pontos do mesmo tipo no mesmo km do mesmo grupo: aviso, vale o mais recente (desempate pelo id).
 * - Rascunho entra, marcado. Janela antiga (sem via, faixa ou sentido) entra como pista, marcada incompleta.
 * - Testemunho no mesmo km da janela sobrescreve só a espessura das camadas que mostra (o material fica o
 *   da janela) e avisa quando diverge mais de 1 cm. Testemunho sem janela no km não é nó de intervalo;
 *   as camadas que ele não mostra vêm da transição estimada, se houver.
 */
import { formatDecimal, formatDecimalAte } from "../format";
import { FUNCAO_PAVIMENTO_ROTULO, FUNCOES_PAVIMENTO, espessuraTotalCm, rotuloMaterial } from "./janela_pavimento";

export interface CamadaEstrutura {
  funcao: string;
  materialCod: string | null;
  materialTexto: string | null;
  espessuraCm: number | null;
}

export interface PontoEstrutura {
  id: string;
  origem: "janela" | "testemunho";
  projetoId: string;
  rodovia: string;
  km: number;
  via: string | null;
  faixa: string | null;
  lado: string | null;
  tipoPista: string | null;
  sentido: string | null;
  conferida: boolean;
  /** Data de gravação (texto ISO); o mais recente vale no mesmo km. */
  recenciaEm: string;
  /** Camadas de cima para baixo. */
  camadas: CamadaEstrutura[];
}

export type FonteCamada = "janela" | "testemunho" | "estimada";

export interface CamadaResolvida extends CamadaEstrutura {
  fonte: FonteCamada;
}

export interface PontoResolvido {
  id: string;
  /** Ids de todos os pontos que formam este (janela e testemunho no mesmo km). */
  ids: string[];
  km: number;
  origem: "janela" | "testemunho" | "janela+testemunho";
  rascunho: boolean;
  incompleto: boolean;
  camadas: CamadaResolvida[];
  espessuraTotalCm: number;
}

export interface Intervalo {
  deKm: number;
  ateKm: number;
  tipo: "transicao" | "mudanca_estrutura";
  /** Transição linear entre duas janelas é sempre estimada. */
  estimado: boolean;
  motivo: string | null;
  rascunho: boolean;
  incompleto: boolean;
  /** Espessura no início e no fim, por camada (sem subleito). Só na transição. */
  camadas: { funcao: string; materialCod: string | null; materialTexto: string | null; de: number | null; ate: number | null }[] | null;
}

export type TipoAviso = "km_duplicado" | "divergencia_janela_testemunho";

export interface Aviso {
  tipo: TipoAviso;
  km: number;
  ids: string[];
  mensagem: string;
}

export interface GrupoEstrutura {
  chave: string;
  projetoId: string;
  rodovia: string;
  via: string;
  /** `pista` ou `acostamento:<lado>`. */
  plataforma: string;
  /** `crescente`, `decrescente`, `indefinido` ou `unica` (pista simples). */
  direcao: string;
  pontos: PontoResolvido[];
  intervalos: Intervalo[];
  avisos: Aviso[];
}

const LIMITE_DIVERGENCIA_CM = 1;
const RANK = new Map(FUNCOES_PAVIMENTO.map((f, i) => [f as string, i]));
const rank = (f: string) => RANK.get(f) ?? 99;
const kmChave = (km: number) => Math.round(km * 1000);
const r2 = (n: number) => Math.round(n * 100) / 100;
const norm = (s: string | null | undefined) => (s ?? "").normalize("NFC").toLowerCase().replace(/\s+/g, " ").trim();

const nomeFuncao = (f: string) => FUNCAO_PAVIMENTO_ROTULO[f] ?? f;

function partesDoGrupo(p: Omit<PontoEstrutura, "camadas">) {
  const via = p.via ?? "principal";
  const acostamento = p.faixa === "acostamento";
  const plataforma = acostamento ? `acostamento:${p.lado ?? "?"}` : "pista";
  const direcao = !acostamento && p.tipoPista === "simples" ? "unica" : (p.sentido ?? "indefinido");
  return { via, plataforma, direcao };
}

/** Chave do grupo que um ponto integra. */
export function chaveDoGrupo(p: Omit<PontoEstrutura, "camadas">): string {
  const { via, plataforma, direcao } = partesDoGrupo(p);
  return [p.projetoId, norm(p.rodovia), via, plataforma, direcao].join("|");
}

/** Ponto sem dado de localização completo (janela antiga): o desenho marca como incompleto. */
function localizacaoIncompleta(p: PontoEstrutura): boolean {
  if (!p.via || (!p.sentido && p.tipoPista !== "simples")) return true;
  if (p.faixa == null) return true;
  if (p.faixa === "acostamento" && !p.lado) return true;
  return false;
}

function chaveMaterial(c: CamadaEstrutura): string {
  const texto = !c.materialCod || c.materialCod === "outro" ? norm(c.materialTexto) : "";
  return `${c.materialCod ?? ""}|${texto}`;
}

const semSubleito = (camadas: readonly CamadaEstrutura[]) => camadas.filter((c) => c.funcao !== "subleito");

/** Compara as estruturas de duas janelas; devolve o motivo da mudança, ou null se a assinatura é igual. */
function motivoDaMudanca(a: readonly CamadaEstrutura[], b: readonly CamadaEstrutura[]): string | null {
  const ca = semSubleito(a);
  const cb = semSubleito(b);
  const fa = ca.map((c) => nomeFuncao(c.funcao)).join(", ");
  const fb = cb.map((c) => nomeFuncao(c.funcao)).join(", ");
  if (fa !== fb) return `As camadas mudam: de "${fa || "nenhuma"}" para "${fb || "nenhuma"}".`;
  for (let i = 0; i < ca.length; i++) {
    if (chaveMaterial(ca[i]) !== chaveMaterial(cb[i])) {
      const nome = (c: CamadaEstrutura) => rotuloMaterial(c.materialCod, c.materialTexto) ?? "não informado";
      return `O material muda na camada ${nomeFuncao(ca[i].funcao)}: de "${nome(ca[i])}" para "${nome(cb[i])}".`;
    }
  }
  return null;
}

/** Fica com o mais recente por km; devolve os escolhidos e os avisos dos descartados. */
function dedupe(pontos: PontoEstrutura[], avisos: Aviso[]): PontoEstrutura[] {
  const porKm = new Map<number, PontoEstrutura[]>();
  for (const p of pontos) {
    const k = kmChave(p.km);
    porKm.set(k, [...(porKm.get(k) ?? []), p]);
  }
  const out: PontoEstrutura[] = [];
  for (const lista of porKm.values()) {
    const ordenada = [...lista].sort((x, y) => (x.recenciaEm === y.recenciaEm ? (x.id < y.id ? 1 : -1) : x.recenciaEm < y.recenciaEm ? 1 : -1));
    out.push(ordenada[0]);
    if (ordenada.length > 1) {
      avisos.push({
        tipo: "km_duplicado",
        km: ordenada[0].km,
        ids: ordenada.map((p) => p.id),
        mensagem: `Há ${ordenada.length} ${ordenada[0].origem === "janela" ? "janelas" : "testemunhos"} no km ${formatDecimal(ordenada[0].km, 3)}. Vale o registro mais recente.`,
      });
    }
  }
  return out.sort((a, b) => a.km - b.km);
}

function ordenarPorFuncao<T extends { funcao: string }>(camadas: T[]): T[] {
  return camadas.map((c, i) => ({ c, i })).sort((x, y) => rank(x.c.funcao) - rank(y.c.funcao) || x.i - y.i).map((x) => x.c);
}

function resolver(p: PontoEstrutura, camadas: CamadaResolvida[], origem: PontoResolvido["origem"], ids: string[], incompletoExtra: boolean): PontoResolvido {
  return {
    id: p.id,
    ids,
    km: p.km,
    origem,
    rascunho: !p.conferida,
    incompleto: incompletoExtra || localizacaoIncompleta(p) || camadas.some((c) => c.espessuraCm == null && c.funcao !== "subleito"),
    camadas,
    espessuraTotalCm: espessuraTotalCm(camadas.map((c) => ({ funcao: c.funcao, espessuraCm: c.espessuraCm }))),
  };
}

/** Janela com as espessuras do testemunho do mesmo km por cima. */
function fundir(janela: PontoEstrutura, core: PontoEstrutura, avisos: Aviso[]): PontoResolvido {
  const camadas: CamadaResolvida[] = janela.camadas.map((c) => ({ ...c, fonte: "janela" as const }));
  const usadas = new Map<string, number>();
  let acrescentou = false;
  for (const cc of core.camadas) {
    if (cc.espessuraCm == null) continue;
    const n = usadas.get(cc.funcao) ?? 0;
    usadas.set(cc.funcao, n + 1);
    const alvo = camadas.filter((c) => c.funcao === cc.funcao)[n];
    if (alvo) {
      if (alvo.espessuraCm != null && Math.abs(alvo.espessuraCm - cc.espessuraCm) > LIMITE_DIVERGENCIA_CM) {
        avisos.push({
          tipo: "divergencia_janela_testemunho",
          km: janela.km,
          ids: [janela.id, core.id],
          mensagem: `No km ${formatDecimal(janela.km, 3)}, ${nomeFuncao(cc.funcao)}: a janela mede ${formatDecimalAte(alvo.espessuraCm, 1)} cm e o testemunho mede ${formatDecimalAte(cc.espessuraCm, 1)} cm. Vale o testemunho.`,
        });
      }
      alvo.espessuraCm = cc.espessuraCm;
      alvo.fonte = "testemunho";
    } else {
      camadas.push({ ...cc, fonte: "testemunho" });
      acrescentou = true;
    }
  }
  return resolver(janela, acrescentou ? ordenarPorFuncao(camadas) : camadas, "janela+testemunho", [janela.id, core.id], false);
}

/** Testemunho sem janela no km: completa as camadas que não mostra pela transição estimada que o cobre. */
function testemunhoSozinho(core: PontoEstrutura, intervalos: Intervalo[], nos: PontoResolvido[]): PontoResolvido {
  const proprias: CamadaResolvida[] = core.camadas.map((c) => ({ ...c, fonte: "testemunho" as const }));
  const iv = intervalos.find((i) => i.tipo === "transicao" && core.km > i.deKm && core.km < i.ateKm);
  if (!iv || !iv.camadas) return resolver(core, proprias, "testemunho", [core.id], true);
  const t = (core.km - iv.deKm) / (iv.ateKm - iv.deKm);
  const esq = nos.find((n) => n.km === iv.deKm);
  const mostradas = new Set(core.camadas.map((c) => c.funcao));
  const camadas = [...proprias];
  iv.camadas.forEach((l, idx) => {
    if (mostradas.has(l.funcao)) return;
    const base = semSubleito(esq?.camadas ?? [])[idx];
    camadas.push({
      funcao: l.funcao,
      materialCod: base?.materialCod ?? null,
      materialTexto: base?.materialTexto ?? null,
      espessuraCm: l.de == null || l.ate == null ? null : r2(l.de + t * (l.ate - l.de)),
      fonte: "estimada",
    });
  });
  return resolver(core, ordenarPorFuncao(camadas), "testemunho", [core.id], false);
}

function intervaloEntre(a: PontoResolvido, b: PontoResolvido): Intervalo {
  const motivo = motivoDaMudanca(a.camadas, b.camadas);
  const comum = { deKm: a.km, ateKm: b.km, rascunho: a.rascunho || b.rascunho, incompleto: a.incompleto || b.incompleto };
  if (motivo) return { ...comum, tipo: "mudanca_estrutura", estimado: false, motivo, camadas: null };
  const ca = semSubleito(a.camadas);
  const cb = semSubleito(b.camadas);
  return {
    ...comum,
    tipo: "transicao",
    estimado: true,
    motivo: null,
    camadas: ca.map((c, i) => ({ funcao: c.funcao, materialCod: c.materialCod, materialTexto: c.materialTexto, de: c.espessuraCm, ate: cb[i].espessuraCm })),
  };
}

function montarGrupo(chave: string, pontos: PontoEstrutura[]): GrupoEstrutura {
  const avisos: Aviso[] = [];
  const janelas = dedupe(pontos.filter((p) => p.origem === "janela"), avisos);
  const cores = dedupe(pontos.filter((p) => p.origem === "testemunho"), avisos);
  const porKm = new Map(cores.map((c) => [kmChave(c.km), c]));

  const nos: PontoResolvido[] = janelas.map((j) => {
    const core = porKm.get(kmChave(j.km));
    if (core) {
      porKm.delete(kmChave(j.km));
      return fundir(j, core, avisos);
    }
    return resolver(j, j.camadas.map((c) => ({ ...c, fonte: "janela" as const })), "janela", [j.id], false);
  });

  const intervalos = nos.slice(1).map((n, i) => intervaloEntre(nos[i], n));
  const sozinhos = [...porKm.values()].map((c) => testemunhoSozinho(c, intervalos, nos));
  const todos = [...nos, ...sozinhos].sort((a, b) => a.km - b.km);

  const ref = pontos[0];
  const { via, plataforma, direcao } = partesDoGrupo(ref);
  return { chave, projetoId: ref.projetoId, rodovia: ref.rodovia.trim(), via, plataforma, direcao, pontos: todos, intervalos, avisos };
}

/** Agrupa os pontos e monta a estrutura de cada grupo. A ordem dos grupos segue a chave. */
export function montarEstruturas(pontos: readonly PontoEstrutura[]): GrupoEstrutura[] {
  const grupos = new Map<string, PontoEstrutura[]>();
  for (const p of pontos) {
    const k = chaveDoGrupo(p);
    grupos.set(k, [...(grupos.get(k) ?? []), p]);
  }
  return [...grupos.keys()].sort().map((k) => montarGrupo(k, grupos.get(k)!));
}
