/**
 * Regras puras do resumo do furo (balão do mapa) — DECISÃO-128, T-281.
 * Sem I/O: a leitura mora em `lib/sondagem/resumo_queries.ts`.
 */
import { formatDate, formatDecimal } from "@/lib/domain/format";

/** `ensaio.tipo` do CBR (`ensaio_catalogo.ts`, tipo_slug de FE02). */
export const TIPO_ENSAIO_CBR = "compactacao_isc_cbr";
/** `sondagem_camada.funcao_pavimento` do subleito (mig 0096). */
export const FUNCAO_SUBLEITO = "subleito";

export type CbrSubleito =
  | { estado: "ok"; valor: number | string; unidade: string; data: string; camada: string }
  | { estado: "sem_subleito" }
  | { estado: "sem_ensaio" }
  | { estado: "falhou" };

export interface NaResumo {
  profM: number | null;
  naoEncontrado: boolean;
}

export interface EnsaioCbr {
  id: string;
  tipo: string;
  data: string;
  criado_em: string;
  resultado_valor: number | string | null;
  resultado_unidade: string | null;
}

/** Camada mais rasa marcada como subleito; sem marcação = null (não se adivinha pela profundidade). */
export function camadaSubleito<T extends { prof_de_m?: unknown; funcao_pavimento?: unknown }>(camadas: T[]): T | null {
  const marcadas = camadas.filter((c) => c.funcao_pavimento === FUNCAO_SUBLEITO);
  if (!marcadas.length) return null;
  return marcadas.reduce((a, b) => (Number(b.prof_de_m) < Number(a.prof_de_m) ? b : a));
}

/** CBR mais recente (data, depois criado_em) entre os ensaios com valor lançado. */
export function cbrDoSubleito<T extends EnsaioCbr>(ensaios: T[]): T | null {
  const validos = ensaios.filter(
    (e) => e.tipo === TIPO_ENSAIO_CBR && e.resultado_valor !== null && e.resultado_valor !== undefined && e.resultado_valor !== ""
  );
  if (!validos.length) return null;
  return validos.reduce((a, b) => {
    const porData = b.data.localeCompare(a.data);
    return (porData !== 0 ? porData : b.criado_em.localeCompare(a.criado_em)) > 0 ? b : a;
  });
}

export function textoCbr(c: CbrSubleito): string {
  switch (c.estado) {
    case "ok": {
      const valor = typeof c.valor === "number" ? formatDecimal(c.valor, 1) : c.valor;
      return `CBR do subleito: ${valor} ${c.unidade} (ensaio de ${formatDate(c.data)})`;
    }
    case "sem_subleito":
      return "CBR do subleito: camada de subleito não marcada";
    case "sem_ensaio":
      return "CBR do subleito: sem ensaio";
    case "falhou":
      return "CBR do subleito: não foi possível carregar";
  }
}

export function textoAlternativoPerfil(r: { codigo: string; nCamadas: number; profundidadeM: number }): string {
  const camadas = r.nCamadas === 0 ? "sem camadas" : `${r.nCamadas} ${r.nCamadas === 1 ? "camada" : "camadas"}`;
  return `Perfil do furo ${r.codigo}: ${camadas} até ${formatDecimal(r.profundidadeM, 2)} m`;
}

export function dataDoFuro(s: { data_fim: string | null; data_inicio: string | null; data_documento: string | null }): string | null {
  return s.data_fim ?? s.data_inicio ?? s.data_documento ?? null;
}

/**
 * Nível d'água do balão. A profundidade vem de `naDoPerfil` (24 h antes da inicial),
 * já aplicada em `carregarFurosPerfil` (`FuroPerfil.naProf`). Sem profundidade, só há
 * "não encontrado" quando existe leitura inicial/24h (a que `naDoPerfil` escolheria).
 */
export function resumoNa(naProf: number | null, leituras: { tipo?: unknown; [k: string]: unknown }[]): NaResumo | null {
  if (naProf !== null) return { profM: naProf, naoEncontrado: false };
  return leituras.some((l) => l.tipo === "24h" || l.tipo === "inicial") ? { profM: null, naoEncontrado: true } : null;
}
