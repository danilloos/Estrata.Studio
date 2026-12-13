/**
 * Habilitação de empreiteira numa obra (T-250.2e, DECISÃO-75). Cálculo puro.
 * Espelha a vigência de `empreiteiras_habilitadas` (migration 0133): ativa, não
 * excluída, `data_inicio <= hoje <= data_fim`; data nula = aberta. Datas em
 * AAAA-MM-DD (comparação de texto vale para esse formato).
 */

export type SituacaoHabilitacao = "vigente" | "vencida" | "futura" | "encerrada";

export const SITUACAO_HABILITACAO_LABEL: Record<SituacaoHabilitacao, string> = {
  vigente: "Vigente",
  vencida: "Vencida",
  futura: "Futura",
  encerrada: "Encerrada",
};

export interface HabilitacaoVigencia {
  ativa: boolean;
  excluido_em: string | null;
  data_inicio: string | null;
  data_fim: string | null;
}

export function situacaoHabilitacao(h: HabilitacaoVigencia, hoje: string): SituacaoHabilitacao {
  if (!h.ativa || h.excluido_em) return "encerrada";
  if (h.data_inicio && h.data_inicio > hoje) return "futura";
  if (h.data_fim && h.data_fim < hoje) return "vencida";
  return "vigente";
}
