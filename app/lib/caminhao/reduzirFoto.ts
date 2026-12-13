/**
 * Redução de foto no navegador antes do upload (T-250 fatia 2b): foto de
 * câmera de celular passa fácil de 8 MB. Canvas → JPEG com lado maior de
 * 2000 px e qualidade 0,85, sem dependência nova. Só roda no navegador; sem
 * `createImageBitmap` (jsdom, navegador antigo) ou em qualquer falha devolve
 * o arquivo original — o servidor continua validando tipo (conteúdo) e tamanho.
 */

export const LADO_MAX_PX = 2000;
export const QUALIDADE_JPEG = 0.85;
/** Foto leve e pequena não precisa ser recodificada. */
const BYTES_SEM_REDUZIR = 2 * 1024 * 1024;

/** Novas dimensões, ou `null` se o lado maior já cabe em `max`. */
export function dimensoesReduzidas(w: number, h: number, max = LADO_MAX_PX): { w: number; h: number } | null {
  const maior = Math.max(w, h);
  if (maior <= max) return null;
  const fator = max / maior;
  return { w: Math.round(w * fator), h: Math.round(h * fator) };
}

export async function reduzirFoto(file: File): Promise<File> {
  if (typeof createImageBitmap !== "function" || typeof document === "undefined") return file;
  try {
    const bitmap = await createImageBitmap(file);
    const novas = dimensoesReduzidas(bitmap.width, bitmap.height);
    if (!novas && file.size <= BYTES_SEM_REDUZIR) {
      bitmap.close?.();
      return file;
    }
    const w = novas?.w ?? bitmap.width;
    const h = novas?.h ?? bitmap.height;
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      bitmap.close?.();
      return file;
    }
    // JPEG não tem transparência: sem fundo, PNG transparente sairia preto.
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(bitmap, 0, 0, w, h);
    bitmap.close?.();
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", QUALIDADE_JPEG));
    if (!blob || blob.size >= file.size) return file;
    return new File([blob], file.name.replace(/\.[^.]+$/, "") + ".jpg", { type: "image/jpeg" });
  } catch {
    return file;
  }
}
