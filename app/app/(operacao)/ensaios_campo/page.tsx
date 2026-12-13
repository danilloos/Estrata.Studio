import { permanentRedirect } from "next/navigation";

/**
 * Tela — Ensaios de Campo (T-30) → 308 redirect pra `/ensaios` (aba Campo).
 *
 * **T-95 (2026-08-29):** "Ensaios de campo" unificado com "Ensaios" numa
 * página só com abas (mesmo nó da cadeia de rastreabilidade, tabelas
 * diferentes) — ver `../ensaios/page.tsx` + `EnsaiosTabs.tsx`. Rota mantida
 * como redirect 308 (Permanent) pra não quebrar links/bookmarks existentes,
 * mesmo padrão já usado em `/fichas/[id]/grade` (T-40.B Phase 2c).
 */
export default async function EnsaiosCampoPage() {
  permanentRedirect("/ensaios");
}
