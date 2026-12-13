import type { JazidaItemKey } from "@/lib/domain/jazida_catalogo/matriz";

/**
 * T-127 — ponte ensaio↔camada (derivação na leitura).
 *
 * Ensaios com ref_tipo='ponto_coleta'/'amostra' (mig 0074) alimentam a matriz
 * de evidências da jazida e o pré-preenchimento de CBR do painel de análise —
 * SEM trigger no banco: o motor sugere, o humano valida (mesma divisão do
 * T-120). Módulo puro (sem I/O) pra ser testável; a query vive em
 * `queries.ts::listEnsaiosByJazidaRef`.
 */

/** Linha mínima de ensaio que a ponte consome (subconjunto de EnsaioListRow). */
export interface PonteEnsaioRow {
  readonly id: string;
  readonly tipo: string;
  readonly resultado_valor: number | string | null;
  readonly resultado_unidade: string | null;
}

/**
 * tipo_slug do catálogo (ENSAIO_CATALOGO) → item da matriz de evidências.
 * Match igual ao restante do sistema: `tipo.trim().toLowerCase()` contra o
 * slug (padrão de `amostragem_pct.ts`/`catalogo_ensaio_obrigatorio.ts`).
 */
const TIPO_PARA_ITEM: Readonly<Record<string, JazidaItemKey>> = {
  compactacao_isc_cbr: "isc_cbr",
  granulometria: "ensaios_caracterizacao",
};

/** Estatísticas de CBR derivadas dos ensaios compactacao_isc_cbr (%). */
export interface CbrDerivado {
  readonly n: number;
  readonly cbrMedioPct: number;
  readonly cbrMinimoPct: number;
}

export interface PonteJazida {
  /** Ensaios por item da matriz — badge "N ensaios → sugere OK" na matriz. */
  readonly contagens: ReadonlyMap<JazidaItemKey, number>;
  readonly cbr: CbrDerivado | null;
}

export function itemKeyParaTipo(tipo: string): JazidaItemKey | null {
  return TIPO_PARA_ITEM[tipo.trim().toLowerCase()] ?? null;
}

/**
 * Coerção do resultado pra número. `resultado_valor` chega como number|string
 * do PostgREST (numeric serializa como string); aceita "8,5" (vírgula pt-BR,
 * o form permite) e descarta não-numérico → null.
 */
function toNumero(valor: number | string | null): number | null {
  if (typeof valor === "number") return Number.isFinite(valor) ? valor : null;
  if (typeof valor !== "string") return null;
  const n = Number.parseFloat(valor.trim().replace(",", "."));
  return Number.isFinite(n) ? n : null;
}

/**
 * CBR médio/mínimo (1 casa) dos ensaios `compactacao_isc_cbr` — insumos do
 * `aplicarTetoHeterogeneidade` (motor T-120) via pré-fill do AnalisePanel.
 * Ensaio sem resultado utilizável não entra nas estatísticas (mas segue
 * contando como evidência na matriz).
 */
export function derivarCbr(ensaios: readonly PonteEnsaioRow[]): CbrDerivado | null {
  const valores = ensaios
    .filter((e) => itemKeyParaTipo(e.tipo) === "isc_cbr")
    .map((e) => toNumero(e.resultado_valor))
    .filter((v): v is number => v !== null);
  if (valores.length === 0) return null;
  const soma = valores.reduce((acc, v) => acc + v, 0);
  return {
    n: valores.length,
    cbrMedioPct: Math.round((soma / valores.length) * 10) / 10,
    cbrMinimoPct: Math.round(Math.min(...valores) * 10) / 10,
  };
}

/** Orquestrador: contagens por item da matriz + estatísticas de CBR. */
export function derivarPonte(ensaios: readonly PonteEnsaioRow[]): PonteJazida {
  const contagens = new Map<JazidaItemKey, number>();
  for (const e of ensaios) {
    const key = itemKeyParaTipo(e.tipo);
    if (key === null) continue;
    contagens.set(key, (contagens.get(key) ?? 0) + 1);
  }
  return { contagens, cbr: derivarCbr(ensaios) };
}
