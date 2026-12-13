import { permanentRedirect } from "next/navigation";

/**
 * Tela — GradeFicha legacy route → 308 redirect para `/fichas/[id]`.
 *
 * **T-40.B Phase 2c (2026-08-05):** rota canônica da ficha mudou de
 * `/fichas/[id]/grade` para `/fichas/[id]`. Wave 1 FEs agora renderizam
 * `<GradeFichaPanel>` direto na rota canônica (spec §6.5 editor Excel-like).
 *
 * Esta rota foi mantida como redirect 308 (Permanent) para:
 *   - Não quebrar links existentes (bookmarks, emails, etc.).
 *   - Preservar testes Playwright que referenciam `/fichas/[id]/grade`.
 *
 * 308 (Permanent Redirect) preserva método HTTP e body — ao contrário do
 * 301 que vira GET. Como esta é uma página (GET), ambos seriam equivalentes;
 * usamos 308 por consistência semântica (RFC 7538).
 *
 * Tipo do redirect omitido (default `RedirectType.push`) — semântica de
 * history não importa para redirect server-side de rota legacy.
 */
export default async function GradeFichaPage(
  props: {
    params: Promise<{ id: string }>;
  }
) {
  const params = await props.params;
  const { id } = params;
  permanentRedirect(`/fichas/${id}`);
}
