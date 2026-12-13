/**
 * Helpers de status da NF-e (T-10).
 *
 * Os 4 status canônicos da tabela `nota_fiscal` são **literalmente compatíveis**
 * com `StatusBadgeStatus` (components/ui/StatusBadge) — basta passar o valor
 * direto para `<StatusBadge status={nf.status} />`. Este módulo concentra:
 *   - O union type `NFeStatus` (refinamento do `string` cru que vem do DB)
 *   - Lista canônica para `<select>`/filtros de DataTable
 *   - Typeguard `isNFeStatus` para validar input da camada de dados
 *
 * Alinhamento com StatusBadge:
 *   rascunho  → neutral  ("Rascunho")
 *   valido    → success  ("Válido")
 *   pendente  → attention ("Pendente")
 *   bloqueado → danger   ("Bloqueado")
 *
 * Semântica operacional:
 *   rascunho  : NF-e recém-cadastrada, dados sendo conferidos pela equipe
 *   valido    : conferida, pronta para entrar em dosagem/usinagem
 *   pendente  : aguardando vínculo (chegada física, lote, anexo PDF) —
 *               corresponde ao alerta "NF-e X pendente de vínculo" do Home
 *   bloqueado : NC detectada (divergência de quantidade, teor fora de tolerância)
 */

import { isOneOf } from "@/lib/domain/lista";

export type NFeStatus = "rascunho" | "valido" | "pendente" | "bloqueado";

/** Lista canônica — ordem de exibição em filtros/selects. */
export const NFE_STATUSES: readonly NFeStatus[] = [
  "rascunho",
  "pendente",
  "valido",
  "bloqueado",
] as const;

/**
 * Typeguard — valida que uma string arbitrária (vinda do DB, form, query)
 * é um NFeStatus canônico. Use para impedir status inválidos entrarem no DB.
 */
export function isNFeStatus(value: string): value is NFeStatus {
  return isOneOf(NFE_STATUSES, value);
}
