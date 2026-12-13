import { IMAGEM_PUBLICA_EXT } from "@/lib/neon/storage";

const LOGO_MAX_BYTES = 2 * 1024 * 1024;
const CABECALHO_BYTES = 12;

export type ArquivoLogo =
  | { ok: true; file: File; ext: string; contentType: string }
  | { ok: false; error: string };

const comeca = (b: Uint8Array, sig: number[], desde = 0) => sig.every((v, i) => b[desde + i] === v);
const ascii = (s: string) => [...s].map((c) => c.charCodeAt(0));

/** Tipo da imagem pela assinatura dos primeiros bytes; `null` se não for PNG/JPEG/GIF/WebP. */
function tipoPelaAssinatura(b: Uint8Array): string | null {
  if (comeca(b, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return "image/png";
  if (comeca(b, [0xff, 0xd8, 0xff])) return "image/jpeg";
  if (comeca(b, ascii("GIF87a")) || comeca(b, ascii("GIF89a"))) return "image/gif";
  if (comeca(b, ascii("RIFF")) && comeca(b, ascii("WEBP"), 8)) return "image/webp";
  return null;
}

/**
 * Valida o arquivo de logo vindo de um FormData (campo `logo`): presente,
 * ≤ 2 MB e só imagem raster — a rota pública responde na origem do app, onde
 * SVG/HTML seria XSS armazenado (T-177). O tipo sai do conteúdo, não do
 * `file.type` que o navegador declara (T-224 F4). Usado pelo logo do cliente e da concessão.
 */
export async function validarArquivoLogo(formData: FormData): Promise<ArquivoLogo> {
  const file = formData.get("logo");
  if (!(file instanceof File) || file.size === 0) return { ok: false, error: "Selecione um arquivo de imagem." };
  if (file.size > LOGO_MAX_BYTES) return { ok: false, error: "Arquivo maior que 2 MB." };
  const cabecalho = new Uint8Array(await file.slice(0, CABECALHO_BYTES).arrayBuffer());
  const contentType = tipoPelaAssinatura(cabecalho);
  const ext = contentType ? IMAGEM_PUBLICA_EXT[contentType] : undefined;
  if (!contentType || !ext) return { ok: false, error: "Use uma imagem PNG, JPG, WebP ou GIF." };
  return { ok: true, file, ext, contentType };
}
