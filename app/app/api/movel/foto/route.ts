/**
 * `POST /api/movel/foto`: uma foto do aplicativo de campo, já estampada no aparelho (multipart: `id`, `sondagemId`, `tipo` e o
 * arquivo `foto`). Sobe depois do registro. Mesmos status de `/api/movel/sync`.
 */
import { guardarFotoCampo } from "@/lib/campo/envio";
import { FOTO_CAMPO_SCHEMA } from "@/lib/campo/protocolo";
import { comSessaoMovel, erroMovel, faltaAceite, responderMovel } from "@/lib/campo/sessao_movel";
import { contentLengthExcede } from "@/lib/http/corpo";
import { recusarOrigemInvalida } from "@/lib/http/origem";
import { ANEXO_MAX_BYTES } from "@/lib/sondagem/schema";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function POST(req: Request): Promise<Response> {
  const deFora = recusarOrigemInvalida(req);
  if (deFora) return deFora;
  return comSessaoMovel(req, async (user) => {
    const recusa = await faltaAceite(user);
    if (recusa) return recusa;
    if (contentLengthExcede(req, ANEXO_MAX_BYTES)) return erroMovel(413, "bad_request", "Foto grande demais.");
    let fd: FormData;
    try {
      fd = await req.formData();
    } catch {
      return erroMovel(400, "bad_request", "Envio inválido.");
    }
    const foto = FOTO_CAMPO_SCHEMA.safeParse({ id: fd.get("id"), sondagemId: fd.get("sondagemId"), tipo: fd.get("tipo") });
    const arquivo = fd.get("foto");
    if (!foto.success || !(arquivo instanceof File) || arquivo.size === 0) return erroMovel(400, "validation", "Foto inválida ou faltando.");
    const r = await guardarFotoCampo(foto.data, arquivo);
    return responderMovel(r.corpo, r.status);
  });
}
