/**
 * Cliente HTTP do Neon Managed Better Auth — SPECS §Migracao-Neon §3, fase M3.
 *
 * Por que não o SDK `@neondatabase/auth`: ele exige Next ≥ 16 (o app está no
 * 15). A API é Better Auth sobre HTTP e o próprio SDK é só um proxy dela — o
 * app faz o mesmo: guarda o token de sessão do Neon num cookie HTTP-only
 * próprio (`pc_session`) e o reapresenta ao Neon Auth do servidor.
 *
 * Sem `import "server-only"` de propósito: o middleware (Edge) também usa.
 * Nada aqui toca segredo. Gestão de usuários (convite, bloqueio, remoção)
 * NÃO usa a API admin do Neon: vai por SQL em `lib/neon/usuarios.ts`.
 */

import { APP_URL } from "@/lib/app-url";
import { enderecoAuth, origemAuth } from "@/lib/instalacao/servicos";

export const NEON_SESSION_COOKIE = "__Secure-neon-auth.session_token";

export type NeonUser = {
  id: string;
  email: string;
  name: string | null;
  emailVerified: boolean;
  role: string | null;
  banned: boolean | null;
  createdAt: string;
};

export type AuthFailure = { ok: false; status: number; code: string; message: string };
export type AuthOk<T> = { ok: true } & T;

function baseUrl(): string {
  const url = enderecoAuth();
  if (!url) throw new Error("[neon-auth] NEON_AUTH_BASE_URL (ou AUTH_BASE_URL) não configurada");
  return url;
}

/**
 * Origin enviado ao Better Auth, que o confere contra a lista de origens
 * confiáveis dele (fora do repositório). Vem de configuração (`NEON_AUTH_ORIGIN`, senão `APP_URL`), não do host do
 * usuário: a chamada sai do servidor e o app guarda o token em cookie próprio,
 * então o usuário no endereço antigo ou no novo usa o mesmo valor. Esse valor
 * (e os endereços aceitos) precisa estar na lista do provedor.
 */
function origin(): string {
  return (origemAuth() || APP_URL).replace(/\/+$/, "");
}

function headers(sessionToken?: string | null): Record<string, string> {
  const h: Record<string, string> = { "Content-Type": "application/json" };
  // Sem origem configurada (produção sem NEXT_PUBLIC_APP_URL), nada é inventado: o Better Auth recusa a chamada e a
  // causa aparece no aviso de configuração do ponto de uso (`urlDaAplicacao`). Não lança aqui: o middleware também usa.
  const o = origin();
  if (o) h.Origin = o;
  if (sessionToken) h.Cookie = `${NEON_SESSION_COOKIE}=${sessionToken}`;
  return h;
}

/** Extrai o valor do cookie de sessão do Neon de um `set-cookie`. */
export function sessionTokenFrom(res: Response): string | null {
  const all = typeof res.headers.getSetCookie === "function" ? res.headers.getSetCookie() : [res.headers.get("set-cookie") ?? ""];
  for (const c of all) {
    const par = c.split(";")[0] ?? "";
    const i = par.indexOf("=");
    if (i > 0 && par.slice(0, i) === NEON_SESSION_COOKIE) return par.slice(i + 1) || null;
  }
  return null;
}

async function falha(res: Response): Promise<AuthFailure> {
  let body: { code?: string; message?: string } = {};
  try {
    body = await res.json();
  } catch {
    /* corpo vazio */
  }
  return { ok: false, status: res.status, code: body.code ?? `HTTP_${res.status}`, message: body.message ?? res.statusText };
}

async function post(path: string, body: unknown, sessionToken?: string | null): Promise<Response> {
  return fetch(`${baseUrl()}${path}`, { method: "POST", headers: headers(sessionToken), body: JSON.stringify(body ?? {}), cache: "no-store" });
}

async function get(path: string, sessionToken?: string | null): Promise<Response> {
  return fetch(`${baseUrl()}${path}`, { headers: headers(sessionToken), cache: "no-store" });
}

export async function signInEmail(
  email: string,
  password: string
): Promise<AuthOk<{ sessionToken: string; user: NeonUser }> | AuthFailure> {
  const res = await post("/sign-in/email", { email, password });
  if (!res.ok) return falha(res);
  const token = sessionTokenFrom(res);
  const body = (await res.json()) as { user: NeonUser };
  if (!token) return { ok: false, status: 500, code: "NO_SESSION_COOKIE", message: "Neon Auth não devolveu sessão" };
  return { ok: true, sessionToken: token, user: body.user };
}

export async function getSessionUser(sessionToken: string): Promise<NeonUser | null> {
  const res = await get("/get-session", sessionToken);
  if (!res.ok) return null;
  const body = (await res.json()) as { user?: NeonUser } | null;
  return body?.user ?? null;
}

/** JWT (EdDSA, ~15 min) que o Data API aceita. Null = sessão inválida/revogada. */
export async function getJwt(sessionToken: string): Promise<string | null> {
  const res = await get("/token", sessionToken);
  if (!res.ok) return null;
  const body = (await res.json()) as { token?: string };
  return body.token ?? null;
}

export type RenovacaoJwt = { estado: "ok"; jwt: string } | { estado: "recusado" } | { estado: "indisponivel" };

// A renovação é de servidor para servidor (rede privada): 3 s sobram. Com o serviço de login fora e a conexão pendurada,
// é o tempo máximo que UMA página espera por ela (depois disso `jwtDaSessao` pausa as tentativas por alguns segundos).
const RENOVACAO_TIMEOUT_MS = 3000;

/**
 * Renova o JWT separando recusa de indisponibilidade. Só 401/403 (ou 200 sem token) dizem que a sessão acabou.
 * 5xx, 429, outro status, exceção de rede, tempo esgotado ou corpo ilegível NÃO dizem nada sobre a sessão: o
 * chamador não pode apagar cookie nem tratar o usuário como deslogado.
 */
export async function renovarJwt(sessionToken: string): Promise<RenovacaoJwt> {
  try {
    const res = await fetch(`${baseUrl()}/token`, {
      headers: headers(sessionToken),
      cache: "no-store",
      signal: AbortSignal.timeout(RENOVACAO_TIMEOUT_MS),
    });
    if (res.status === 401 || res.status === 403) return { estado: "recusado" };
    if (!res.ok) return { estado: "indisponivel" };
    const body = (await res.json()) as { token?: string };
    return body.token ? { estado: "ok", jwt: body.token } : { estado: "recusado" };
  } catch {
    return { estado: "indisponivel" };
  }
}

/** `false`: o serviço de login não confirmou o encerramento. */
export async function signOut(sessionToken: string): Promise<boolean> {
  return post("/sign-out", {}, sessionToken).then((r) => r.ok, () => false);
}

export async function resetPassword(token: string, newPassword: string): Promise<{ ok: true } | AuthFailure> {
  const res = await post("/reset-password", { token, newPassword });
  return res.ok ? { ok: true } : falha(res);
}

export async function changePassword(
  sessionToken: string,
  currentPassword: string,
  newPassword: string
): Promise<{ ok: true; novaSessao: string | null } | AuthFailure> {
  const res = await post("/change-password", { currentPassword, newPassword, revokeOtherSessions: true }, sessionToken);
  // Revogar as outras sessões gera um token novo para esta — vem no set-cookie.
  return res.ok ? { ok: true, novaSessao: sessionTokenFrom(res) } : falha(res);
}
