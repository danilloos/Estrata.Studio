/**
 * KPIs agregados de usinagem (T-108) — PDF ENG PAV §2.7: "taxa de reprovação
 * de lotes" · §1.6: "desvio médio de teor".
 *
 * Funções puras — sem IO, sem Supabase. O caller (`lib/lote/queries.ts`)
 * busca as rows e delega o cálculo aqui, mesmo padrão de
 * `calcularTaxaContaminacao` em `lib/pilha/schema.ts`.
 */

/** Subconjunto de `LoteStatus` (lib/lote/status.ts) — cópia deliberada para
 *  não criar dependência de lib/lote em lib/domain/usinagem. */
type LoteStatusLike = "rascunho" | "valido" | "bloqueado" | "liberado";

export interface UsinagemKpiRow {
  status: LoteStatusLike;
  teor_ligante_aferido: number | null;
  teor_ligante_alvo: number | null;
}

export interface UsinagemKpis {
  /** Lotes que já passaram pela decisão do motor (exclui rascunho — ainda não avaliado). */
  lotesAvaliados: number;
  /** Lotes com status atual `bloqueado` — teor fora da tolerância, sem liberação. */
  lotesReprovados: number;
  /** Percentual 0-100 sobre `lotesAvaliados`; null quando nenhum lote foi avaliado. */
  taxaReprovacaoPercent: number | null;
  /** Lotes com teor aferido E alvo (denominador do desvio). */
  lotesComTeor: number;
  /** Média de |teor_aferido − teor_alvo| em pontos percentuais; null sem dado. */
  desvioMedioTeorPP: number | null;
}

/**
 * Reprovado = status atual `bloqueado`. `liberado` não conta: passou por
 * decisão humana com justificativa e foi liberado para aplicação — não é
 * mais uma reprovação em aberto, é uma reprovação superada.
 *
 * `rascunho` fica fora do denominador (não do numerador): lote ainda não
 * avaliado não é "reprovação" nem "aprovação", é ausência de decisão —
 * mesmo raciocínio do "N de M medidas" do KPI de contaminação (T-106).
 */
export function calcularUsinagemKpis(lotes: UsinagemKpiRow[]): UsinagemKpis {
  const avaliados = lotes.filter((l) => l.status !== "rascunho");
  const reprovados = lotes.filter((l) => l.status === "bloqueado");

  const comTeor = lotes.filter(
    (l) => l.teor_ligante_aferido !== null && l.teor_ligante_alvo !== null
  );
  const desvios = comTeor.map((l) =>
    Math.abs(l.teor_ligante_aferido! - l.teor_ligante_alvo!)
  );

  return {
    lotesAvaliados: avaliados.length,
    lotesReprovados: reprovados.length,
    taxaReprovacaoPercent:
      avaliados.length === 0
        ? null
        : Number(((reprovados.length / avaliados.length) * 100).toFixed(1)),
    lotesComTeor: comTeor.length,
    desvioMedioTeorPP:
      desvios.length === 0
        ? null
        : Number(
            (desvios.reduce((a, b) => a + b, 0) / desvios.length).toFixed(3)
          ),
  };
}
