import "server-only";

import { jwtDaSessao, verificarJwtDetalhado, type AppUser } from "@/lib/neon/session";
import { usuarioAceitouVigente } from "@/lib/lgpd/aceite";
import { ipDoCliente } from "@/lib/neon/tentativas";
import { estourouLimite } from "@/lib/rate-limit";
import { comClienteDeDados, createServerClient, criarDbClient } from "@/lib/supabase-server";
import type { CodigoErroMovel, ErroMovel } from "./acesso";

/**
 * Sessão do aplicativo de campo: o token do serviço de login vem em `Authorization: Bearer`, sem cookie. Dentro de
 * `comSessaoMovel`, `createServerClient()` devolve o cliente de dados desse usuário, então as leituras e as funções de
 * permissão do site valem aqui sem mudança. Não há obra ativa nem cliente assumido: o que depende de obra vem no corpo.
 */

// O token vai num cabeçalho `Cookie` para o serviço de login: só os caracteres dele passam (nada de `;`, vírgula ou espaço).
const BEARER = /^Bearer ([\w.%+/=~-]{16,1024})$/;

export function tokenMovel(req: Request): string | null {
  return BEARER.exec(req.headers.get("authorization") ?? "")?.[1] ?? null;
}

export function responderMovel(corpo: object, status = 200): Response {
  return Response.json({ ...corpo, serverNow: new Date().toISOString() }, { status, headers: { "Cache-Control": "no-store" } });
}

export function erroMovel(status: number, code: CodigoErroMovel, error: string, esperaS?: number): Response {
  const corpo: ErroMovel = { ok: false, code, error, ...(esperaS ? { esperaS } : {}) };
  return responderMovel(corpo, status);
}

/** Mesma regra das telas (`exigirAceiteVigente`): o Master da plataforma não aceita política de cliente. Null = pode seguir. */
export async function faltaAceite(user: AppUser): Promise<Response | null> {
  if (await usuarioAceitouVigente(user.id)) return null;
  if ((await (await createServerClient()).rpc("is_platform_admin")).data) return null;
  return erroMovel(403, "aceite", "Entre no site pelo navegador e aceite a política de privacidade. Depois volte ao aplicativo.");
}

const LIMITE_POR_MINUTO = 120;
// Antes de perguntar ao serviço de login: token inventado não chega lá em enxurrada. Folgado, porque na rede do celular
// muitos aparelhos saem pelo mesmo endereço.
const LIMITE_POR_IP = 600;

export async function comSessaoMovel(req: Request, fazer: (user: AppUser) => Promise<Response>): Promise<Response> {
  const semSessao = () => erroMovel(401, "unauthorized", "Sua sessão terminou. Entre de novo.");
  // Serviço de login fora do ar não diz nada sobre a sessão: o aplicativo guarda o token e tenta depois.
  const indisponivel = () => erroMovel(503, "server_error", "O serviço de login está indisponível por instantes. Tente de novo.");

  const muitas = () => erroMovel(429, "server_error", "Muitas requisições. Tente de novo em instantes.");

  const token = tokenMovel(req);
  if (!token) return semSessao();
  if (estourouLimite(`movel-ip:${await ipDoCliente()}`, LIMITE_POR_IP, 60_000)) return muitas();
  const sessao = await jwtDaSessao(token, null);
  if (!sessao) return semSessao();
  if ("indisponivel" in sessao) return indisponivel();
  const v = await verificarJwtDetalhado(sessao.jwt);
  if (v.estado === "indisponivel") return indisponivel();
  if (v.estado !== "ok") return semSessao();
  if (estourouLimite(`movel:${v.user.id}`, LIMITE_POR_MINUTO, 60_000)) return muitas();
  return comClienteDeDados(criarDbClient(sessao.jwt, v.user, token), () => fazer(v.user));
}
