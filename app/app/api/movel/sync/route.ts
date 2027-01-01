/**
 * `POST /api/movel/sync`: um registro do aplicativo de campo por vez (`CAMPO_OP_SCHEMA`). A permissão é a RLS do usuário do
 * token. Status: 200 gravado ou já gravado; 400, 403 e 409 `stale` recusa; 409 `aguardando`, 401, 429 e 503 o aplicativo guarda e tenta depois.
 */
import { aplicarOpCampo } from "@/lib/campo/envio";
import { CAMPO_OP_SCHEMA } from "@/lib/campo/protocolo";
import { comSessaoMovel, erroMovel, faltaAceite, responderMovel } from "@/lib/campo/sessao_movel";
import { recusarOrigemInvalida } from "@/lib/http/origem";
import { comMomentoDoRegistro } from "@/lib/supabase-server";
import { lerJsonLimitado } from "@/lib/malha/corpo";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** 26 camadas com todos os textos no limite somam perto de 40 KB. */
const MAX_BYTES = 128 * 1024;

export async function POST(req: Request): Promise<Response> {
  const deFora = recusarOrigemInvalida(req);
  if (deFora) return deFora;
  return comSessaoMovel(req, async (user) => {
    const recusa = await faltaAceite(user);
    if (recusa) return recusa;
    const lido = await lerJsonLimitado(req, MAX_BYTES);
    if (!lido.ok) return erroMovel(lido.status, "bad_request", lido.erro);
    const op = CAMPO_OP_SCHEMA.safeParse(lido.corpo);
    if (!op.success) return erroMovel(400, "validation", op.error.issues[0]?.message ?? "Registro inválido.");
    const r = await comMomentoDoRegistro("registradoEm" in op.data ? op.data.registradoEm : undefined, () => aplicarOpCampo(op.data));
    return responderMovel(r.corpo, r.status);
  });
}
