import { permanentRedirect } from "next/navigation";

/**
 * Tela — Pátios de Fresado (Fase 2) → 308 redirect pra `/rap`.
 *
 * **T-97 (2026-08-29):** "Pátio de fresado" fundido em "Pilha de RAP" —
 * são a mesma entidade real, `estoque_pilha` ganhou `usina_id` (migration
 * 0057). Rota mantida como redirect 308 (Permanent) pra não quebrar
 * links/bookmarks existentes, mesmo padrão de `/ensaios_campo`→`/ensaios`
 * (T-95) e `/fichas/[id]/grade` (T-40.B Phase 2c).
 */
export default async function PatiosFresadoPage() {
  permanentRedirect("/rap");
}
