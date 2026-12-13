import "server-only";

import { cookies } from "next/headers";
import { getJwt } from "./auth-client";
import { APP_JWT_COOKIE, APP_SESSION_COOKIE, SESSION_COOKIE_OPTS } from "./session";

/**
 * Grava os cookies de sessão do app depois de um login no Neon Auth —
 * SPECS §Migracao-Neon §3. Fora de `auth-actions.ts` de propósito: lá é
 * `"use server"` e todo export vira endpoint chamável pelo browser (um
 * `gravarSessao` exportado deixaria qualquer um gravar o cookie que quisesse).
 * Usado também pela restauração de conta (SPECS §Conta-Cancelamento §5).
 */
export async function gravarSessao(sessionToken: string): Promise<void> {
  const jar = await cookies();
  jar.set(APP_SESSION_COOKIE, sessionToken, SESSION_COOKIE_OPTS);
  const jwt = await getJwt(sessionToken);
  if (jwt) jar.set(APP_JWT_COOKIE, jwt, { ...SESSION_COOKIE_OPTS, maxAge: undefined });
}
