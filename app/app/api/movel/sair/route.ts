/** `POST /api/movel/sair`: encerra no serviço de login a sessão do token que veio no cabeçalho. */
import { recusarOrigemInvalida } from "@/lib/http/origem";
import { signOut } from "@/lib/neon/auth-client";
import { erroMovel, responderMovel, tokenMovel } from "@/lib/campo/sessao_movel";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function POST(req: Request): Promise<Response> {
  const origemInvalida = recusarOrigemInvalida(req);
  if (origemInvalida) return origemInvalida;
  const token = tokenMovel(req);
  if (!token) return erroMovel(401, "unauthorized", "Sem sessão.");
  await signOut(token);
  return responderMovel({ ok: true });
}
