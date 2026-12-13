// T-274 A-2 — teto de upload multipart ANTES de `request.formData()` carregar tudo na memória.
// O corpo multipart pesa um pouco mais que os arquivos (limites, nomes, cabeçalhos de cada parte).
export const MARGEM_MULTIPART_BYTES = 64 * 1024;

/**
 * `true` quando o `Content-Length` declarado passa de `maxBytes` + margem do multipart.
 * Ausente, zero ou ilegível não recusa: as checagens de tamanho após o parse continuam valendo.
 */
export function contentLengthExcede(request: Request, maxBytes: number): boolean {
  const declarado = Number(request.headers.get("content-length") ?? 0);
  return declarado > maxBytes + MARGEM_MULTIPART_BYTES;
}
