/**
 * `POST /api/movel/entrar`: login do aplicativo de campo. Corpo `{ email, senha }`; devolve o token de sessão no corpo,
 * sem cookie. Limites, espera e frases são os do site (`conferirLogin`).
 */
import { conferirLogin } from "@/lib/neon/entrar";
import { recusarOrigemInvalida } from "@/lib/http/origem";
import { lerJsonLimitado } from "@/lib/malha/corpo";
import { erroMovel, responderMovel } from "@/lib/campo/sessao_movel";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const MAX_BYTES = 4096;
const CODIGO = {
  400: "bad_request",
  401: "unauthorized",
  403: "forbidden",
  429: "server_error",
  500: "server_error",
  503: "server_error",
} as const;

export async function POST(req: Request): Promise<Response> {
  const origemInvalida = recusarOrigemInvalida(req);
  if (origemInvalida) return origemInvalida;
  const lido = await lerJsonLimitado(req, MAX_BYTES);
  if (!lido.ok) return erroMovel(lido.status, "bad_request", lido.erro);
  const { email, senha } = (lido.corpo ?? {}) as { email?: unknown; senha?: unknown };
  const r = await conferirLogin(email, senha);
  if (!r.ok) return erroMovel(r.status, CODIGO[r.status], r.error, r.esperaS);
  return responderMovel({ ok: true, token: r.sessionToken });
}
