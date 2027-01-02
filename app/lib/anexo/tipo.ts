/** Tipos aceitos em anexo de tarefa — espelha `allowed_mime_types` do bucket (mig 0088). */
export const MIME_DOCX =
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
export const MIME_XLSX =
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

const ASSINATURAS: { mime: string; bytes: number[] }[] = [
  { mime: "application/pdf", bytes: [0x25, 0x50, 0x44, 0x46] },
  { mime: "image/png", bytes: [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] },
  { mime: "image/jpeg", bytes: [0xff, 0xd8, 0xff] },
];

function comeca(header: Uint8Array, bytes: number[], offset = 0): boolean {
  if (header.length < offset + bytes.length) return false;
  return bytes.every((b, i) => header[offset + i] === b);
}

/**
 * Mime pelo CONTEÚDO (primeiros bytes), nunca pelo nome: o nome só desempata
 * docx × xlsx, que são ambos ZIP. Devolve null para tipo não aceito.
 */
const MIMES_FOTO = new Set(["image/png", "image/jpeg", "image/webp"]);
const ERRO_FOTO_TIPO = "Apenas fotos PNG, JPEG ou WEBP são aceitas.";

/**
 * Foto de campo (T-214 A-02): o tipo sai do CONTEÚDO, nunca do `file.type`
 * declarado pelo browser (que aceitava `image/svg+xml`). Devolve uma cópia do
 * arquivo com o MIME detectado, que segue como `contentType` no upload.
 */
export async function fotoComMimeReal(
  file: File
): Promise<{ ok: true; file: File } | { ok: false; error: string }> {
  const cabecalho = new Uint8Array(await file.slice(0, 16).arrayBuffer());
  const mime = detectarMimeArquivo(cabecalho, file.name);
  if (!mime || !MIMES_FOTO.has(mime)) return { ok: false, error: ERRO_FOTO_TIPO };
  return { ok: true, file: new File([file], file.name, { type: mime }) };
}

export const MIME_XML = "application/xml";

const ASCII = (s: string) => Array.from(s, (c) => c.charCodeAt(0));
/** Começos aceitos de XML (depois de BOM e espaços): prólogo ou raiz de NF-e. HTML e SVG sem prólogo não passam. */
const COMECOS_XML = ["<?xml", "<nfeProc", "<NFe"].map(ASCII);

function ehXml(header: Uint8Array): boolean {
  let i = comeca(header, [0xef, 0xbb, 0xbf]) ? 3 : 0;
  while (i < header.length && (header[i] === 0x20 || header[i] === 0x09 || header[i] === 0x0a || header[i] === 0x0d)) i++;
  return COMECOS_XML.some((c) => comeca(header, c, i));
}

/**
 * `aceitarXml` (padrão falso): quem lê nota fiscal pede o reconhecimento de XML. Os outros usos (anexo de tarefa,
 * sondagem, planilhas) seguem recusando XML, como antes.
 */
export function detectarMimeArquivo(header: Uint8Array, nomeArquivo: string, aceitarXml = false): string | null {
  for (const a of ASSINATURAS) {
    if (comeca(header, a.bytes)) return a.mime;
  }
  if (aceitarXml && ehXml(header)) return MIME_XML;
  if (comeca(header, [0x52, 0x49, 0x46, 0x46]) && comeca(header, [0x57, 0x45, 0x42, 0x50], 8)) {
    return "image/webp";
  }
  if (comeca(header, [0x50, 0x4b, 0x03, 0x04])) {
    const ext = nomeArquivo.toLowerCase().split(".").pop();
    if (ext === "docx") return MIME_DOCX;
    if (ext === "xlsx") return MIME_XLSX;
  }
  return null;
}
