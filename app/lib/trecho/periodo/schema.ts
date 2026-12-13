import { z } from "@/lib/zod";
import type { StatusBadgeStatus } from "@/lib/domain/types";
import type { PeriodoMedicaoStatus } from "../status";

/**
 * Schema de Período de Medição (T-29 + T-29.B + T-29.D) — fatia 4 do T-53.
 *
 * Vertical slice ao lado de `periodo/queries.ts` (fatia 1). Não depende da base
 * de trecho: período não tem geometria.
 */

import { periodoMedicaoToBadgeStatus } from "../status";
export { periodoMedicaoToBadgeStatus };

// ----------------------------------------------------------------------------
// T-29.B — Schema de transição de status do período
// ----------------------------------------------------------------------------

/**
 * Schema do form de transição de status do `periodo_medicao`.
 *
 *   - `periodoId`  — UUID do período (vindo do URL).
 *   - `novoStatus` — destino da transição (enum canônico).
 *   - `justificativa` — obrigatória apenas quando `exigeJustificativaPeriodo`
 *     retorna true (cancelar de qualquer origem, ou reabrir de em_fechamento).
 *
 * O check de "transição permitida" é feito server-side em `updatePeriodoStatus`
 * (queries.ts), não no zod — o zod só valida forma (UUID válido, enum válido).
 * Razão: a máquina de transições pode mudar com regras de negócio; manter no
 * queries.ts centraliza a lógica perto do DB (defense in depth).
 */
export const PERIODO_STATUS_UPDATE_SCHEMA = z.object({
  periodoId: z.string().trim().guid("Período de medição inválido"),
  novoStatus: z
    .string()
    .trim()
    .min(1, "Status é obrigatório")
    .refine(
      (v): v is PeriodoMedicaoStatus =>
        v === "aberto" ||
        v === "em_fechamento" ||
        v === "fechado" ||
        v === "cancelado",
      "Status de período inválido"
    ),
  justificativa: z
    .string()
    .trim()
    .max(2000, "Máximo 2000 caracteres")
    .optional()
    .or(z.literal("").transform(() => undefined)),
});

export type PeriodoStatusUpdateValues = z.infer<
  typeof PERIODO_STATUS_UPDATE_SCHEMA
>;

/**
 * Schema do form de abertura de novo período de medição (T-29.D).
 *
 *   - `mes_referencia` — 1º dia do mês (convenção da tabela, ver mig 0013).
 *   - `empreiteira_id` — escopo pelo `<select>` já filtrado por
 *     `listEmpreiteirasForProducaoSelect` (só contratos ativos na obra).
 *
 * `numero` NÃO entra no form — é calculado pela app (count + 1) em
 * `createPeriodoMedicao` (queries.ts), como já documentado na coluna.
 */
export const PERIODO_MEDICAO_CREATE_SCHEMA = z.object({
  mes_referencia: z
    .string()
    .trim()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Mês de referência inválido"),
  empreiteira_id: z.string().trim().guid("Selecione uma empreiteira"),
});

export type PeriodoMedicaoCreateValues = z.infer<
  typeof PERIODO_MEDICAO_CREATE_SCHEMA
>;

export interface PeriodoMedicaoListRow {
  id: string;
  mes_referencia: string; // YYYY-MM-01
  numero: number;
  status: PeriodoMedicaoStatus;
  aberto_em: string;
  fechado_em: string | null;
  valor_acumulado: number | null;
  empreiteira_id: string;
  empreiteira_nome: string;
  qtd_etapas: number;
  criado_em: string;
}

/**
 * Detalhe de um período (T-29 step 2) — sem JOINs adicionais (a listagem de
 * producao_etapa é carregada em chamada separada).
 */
export interface PeriodoMedicaoDetalhe extends PeriodoMedicaoListRow {
  atualizado_em: string | null;
}

/**
 * T-272 F8 (DECISÃO-135): aplicação por descarga ainda aberta (sem área informada) que impede fechar o período.
 * Mesma definição do SQL (0174): não fechada, não excluída, status rascunho/em_execucao e quantidade_t > 0.
 */
export interface AplicacaoAbertaDoPeriodo {
  id: string;
  data_aplicacao: string;
  quantidade_t: number;
  rodovia: string;
  km_inicial: number;
  km_final: number;
}

export function periodoToBadgeStatus(
  status: PeriodoMedicaoStatus
): StatusBadgeStatus {
  return periodoMedicaoToBadgeStatus(status);
}

