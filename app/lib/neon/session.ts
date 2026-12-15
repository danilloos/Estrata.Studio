import { createRemoteJWKSet, jwtVerify, decodeJwt } from "jose";
import { enderecoAuth } from "@/lib/instalacao/servicos";
import { renovarJwt } from "./auth-client";

/**
 * Sessão do app sobre o Neon Auth — SPECS §Migracao-Neon §3, fase M3.
 *
 * Dois cookies HTTP-only, ambos do domínio do app:
 *   - `pc_session`: token de sessão do Neon Auth (7 dias). É a credencial.
 *   - `pc_jwt`: JWT EdDSA (~15 min) emitido pelo Neon Auth para esta sessão.
 *     Vai como Bearer ao Data API e identifica o usuário no servidor.
 *     O middleware o renova quando falta < 60 s para expirar.
 *
 * O JWT é SEMPRE verificado (assinatura via JWKS do Neon Auth + `exp`) antes
 * de ser usado como identidade — o cookie é HTTP-only, mas o servidor não
 * confia em conteúdo de cookie sem prova.
 */

export const APP_SESSION_COOKIE = "pc_session";
export const APP_JWT_COOKIE = "pc_jwt";

export const SESSION_COOKIE_OPTS = {
  path: "/",
  httpOnly: true,
  sameSite: "lax" as const,
  secure: process.env.NODE_ENV === "production",
  maxAge: 60 * 60 * 24 * 7,
};

export const JWT_RENOVAR_ANTES_S = 60;

export type AppUser = {
  id: string;
  email: string | null;
  name: string | null;
  emailVerified: boolean;
};

let jwks: ReturnType<typeof createRemoteJWKSet> | null = null;
function getJwks() {
  if (!jwks) {
    const base = enderecoAuth();
    if (!base) throw new Error("[session] NEON_AUTH_BASE_URL (ou AUTH_BASE_URL) não configurada");
    jwks = createRemoteJWKSet(new URL(`${base}/.well-known/jwks.json`));
  }
  return jwks;
}

/**
 * T-224 F3 (C-15). Algoritmo sempre restrito a assimétricos (barra `none` e
 * HS*). Emissor e audiência só são exigidos quando as variáveis estão
 * definidas: o valor real vem do payload do `pc_jwt` de produção e exigir um
 * valor chutado deslogaria todo mundo.
 */
function opcoesVerificacao() {
  const issuer = process.env.NEON_AUTH_JWT_ISSUER || undefined;
  const audience = process.env.NEON_AUTH_JWT_AUDIENCE || undefined;
  return { algorithms: ["EdDSA", "ES256", "RS256"], ...(issuer && { issuer }), ...(audience && { audience }) };
}

/** Verifica o JWT do Neon Auth. Null se inválido/expirado. */
export async function verificarJwt(token: string | undefined | null): Promise<AppUser | null> {
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, getJwks(), opcoesVerificacao());
    if (typeof payload.sub !== "string") return null;
    return {
      id: payload.sub,
      email: typeof payload.email === "string" ? payload.email : null,
      name: typeof payload.name === "string" ? payload.name : null,
      emailVerified: payload.emailVerified === true,
    };
  } catch {
    return null;
  }
}

/** Segundos até o JWT expirar (sem verificar assinatura — só para decidir renovar). */
export function segundosParaExpirar(token: string | undefined | null, agoraMs = Date.now()): number {
  if (!token) return -1;
  try {
    const { exp } = decodeJwt(token);
    return typeof exp === "number" ? exp - Math.floor(agoraMs / 1000) : -1;
  } catch {
    return -1;
  }
}

/**
 * Garante um JWT válido para a sessão: reaproveita o do cookie se ainda tem
 * folga; senão pede um novo ao Neon Auth. `renovado` diz ao chamador se deve
 * regravar o cookie `pc_jwt`.
 *
 * Três resultados além do sucesso:
 *  - `null`: sem sessão ou o serviço de login RECUSOU (401/403). O chamador pode apagar os cookies.
 *  - `{ indisponivel: true }`: o serviço de login falhou (5xx, tempo esgotado, exceção) e não há token que ainda
 *    valha. NÃO é sessão e NÃO é "deslogado": o chamador não apaga cookie e não serve nada protegido.
 *  - falha na renovação mas o token do cookie ainda não venceu: segue com ele (a assinatura e o `exp` continuam
 *    sendo conferidos por `verificarJwt`).
 */
export type SessaoJwt = { jwt: string; renovado: boolean } | { indisponivel: true } | null;

export async function jwtDaSessao(
  sessionToken: string | undefined | null,
  jwtAtual: string | undefined | null
): Promise<SessaoJwt> {
  if (!sessionToken) return null;
  if (jwtAtual && segundosParaExpirar(jwtAtual) > JWT_RENOVAR_ANTES_S) {
    return { jwt: jwtAtual, renovado: false };
  }
  const r = await renovarJwt(sessionToken);
  if (r.estado === "ok") return { jwt: r.jwt, renovado: true };
  if (r.estado === "recusado") return null;
  if (jwtAtual && segundosParaExpirar(jwtAtual) > 0) return { jwt: jwtAtual, renovado: false };
  return { indisponivel: true };
}
