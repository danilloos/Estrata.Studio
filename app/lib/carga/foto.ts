import "server-only";

import { fotoComMimeReal } from "@/lib/anexo/tipo";
import { FOTO_MAX_BYTES } from "@/lib/caminhao/status";
import type { FotoValidada } from "./queries";

/**
 * Foto da saída vinda de um FormData (action online e `/api/sync/saida-fotos`; 5b, SEC-2: um só lugar).
 * Obrigatória, até 8 MB, tipo pelo CONTEÚDO (`fotoComMimeReal`), nunca pelo `file.type` declarado.
 */
export async function lerFotoSaida(fd: FormData, campo: string): Promise<{ foto?: FotoValidada; erro?: string }> {
  const file = fd.get(campo);
  if (!(file instanceof File) || file.size === 0) return { erro: "Tire a foto (obrigatória)." };
  if (file.size > FOTO_MAX_BYTES) return { erro: "Foto acima de 8 MB — tire de novo com resolução menor." };
  const r = await fotoComMimeReal(file);
  if (!r.ok) return { erro: r.error };
  return { foto: { file: r.file, mime: r.file.type } };
}
