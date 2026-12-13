/**
 * Leitura de corpo JSON com teto de bytes (T-214 C-12).
 *
 * `Content-Length` sozinho não protege: upload chunked não declara tamanho e
 * `request.json()` carregaria tudo na memória. Aqui o corpo é lido como stream
 * e a leitura aborta assim que a contagem passa do teto.
 */

export type CorpoJson =
  | { ok: true; corpo: unknown }
  | { ok: false; status: 400 | 413; erro: string };

const ERRO_NAO_JSON = "Corpo não é JSON.";

export async function lerJsonLimitado(
  request: Request,
  maxBytes: number,
  erroGrande = "Corpo grande demais."
): Promise<CorpoJson> {
  const grande: CorpoJson = { ok: false, status: 413, erro: erroGrande };

  if (Number(request.headers.get("content-length") ?? 0) > maxBytes) return grande;
  if (!request.body) return { ok: false, status: 400, erro: ERRO_NAO_JSON };

  const leitor = request.body.getReader();
  const pedacos: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await leitor.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await leitor.cancel();
      return grande;
    }
    pedacos.push(value);
  }

  const bytes = new Uint8Array(total);
  let pos = 0;
  for (const p of pedacos) {
    bytes.set(p, pos);
    pos += p.byteLength;
  }
  try {
    return { ok: true, corpo: JSON.parse(new TextDecoder().decode(bytes)) };
  } catch {
    return { ok: false, status: 400, erro: ERRO_NAO_JSON };
  }
}
