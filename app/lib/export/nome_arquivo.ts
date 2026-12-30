/**
 * Sanitiza filename para header Content-Disposition (RFC 6266).
 *
 * Remove caracteres não-ASCII e path separators — evita header injection.
 * Fallback para `ficha.<ext>` se ID/unique_id tiver apenas caracteres inválidos.
 */
export function sanitizeFilename(input: string, ext: string): string {
  const cleaned = input
    .replace(/[^\w\d\-._]/g, "_") // não-word vira _
    .replace(/_+/g, "_") // collapse ___
    .replace(/^[._]+|[._]+$/g, ""); // trim leading/trailing ._
  const safe = cleaned || `ficha`;
  return `${safe}.${ext}`;
}
