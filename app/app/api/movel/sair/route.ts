/** `POST /api/movel/sair`: encerra no serviço de login a sessão do token que veio no cabeçalho. */
import { origemPermitida } from "@/lib/http/origem";
import { signOut } from "@/lib/neon/auth-client";
import { erroMovel, responderMovel, tokenMovel } from "@/lib/campo/sessao_movel";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function POST(req: Request): Promise<Response> {
  if (!origemPermitida(req)) return erroMovel(403, "forbidden", "Requisição recusada.");
  const token = tokenMovel(req);
  if (!token) return erroMovel(401, "unauthorized", "Sem sessão.");
  if (await signOut(token)) return responderMovel({ ok: true });
  return erroMovel(503, "server_error", "O serviço de login não confirmou a saída. Tente de novo.");
}
