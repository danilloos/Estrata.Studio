/**
 * Paginação server-side (T-64) — compartilhado entre as listagens que
 * ultrapassam o limite implícito do PostgREST (lotes/ensaios/NFs).
 */

export const LISTAGEM_PAGE_SIZE = 50;

/**
 * Extrai `?page=` do searchParams (Server Component). Default 1, nunca < 1.
 *
 * T-49: `key` existe porque uma página pode ter DUAS listagens paginadas
 * independentes. A `/ensaios` é o caso: as abas Laboratório e Campo não
 * colidem no client (Radix só monta a ativa), mas o Server Component carrega
 * as duas no mesmo `Promise.all` — com um param único, avançar a página de
 * uma avançaria a query da outra junto, em silêncio.
 */
export function parsePageParam(
  searchParams: Record<string, string | string[] | undefined>,
  key: string = "page"
): number {
  const raw = searchParams[key];
  const value = Array.isArray(raw) ? raw[0] : raw;
  const parsed = value ? Number.parseInt(value, 10) : 1;
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 1;
}

/** `.range()` do PostgREST é [from, to] inclusivo. */
export function rangeForPage(
  page: number,
  pageSize: number = LISTAGEM_PAGE_SIZE
): { from: number; to: number } {
  const from = (page - 1) * pageSize;
  return { from, to: from + pageSize - 1 };
}
