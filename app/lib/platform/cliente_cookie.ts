import { cookies } from "next/headers";
import { CLIENTE_ASSUMIDO_COOKIE } from "@/lib/auth-cookie";

/** T-262 — id da linha da trilha (`platform_assuncao`) da assunção aberta neste navegador. */
export const ASSUNCAO_COOKIE = "pavicycle_assuncao_id";

const OPCOES = () => ({
  path: "/",
  httpOnly: true,
  sameSite: "lax" as const,
  secure: process.env.NODE_ENV === "production",
});

/**
 * T-209b — cliente assumido do Master Admin, por navegador. O cookie vira o
 * header `X-Cliente-Assumido` em `createServerClient`. Sem `maxAge`: some ao
 * fechar o navegador. O valor só vale para platform admin e cliente ativo —
 * quem valida é o SQL (`current_tenant_id`), não este cookie, e nenhuma decisão
 * de autorização no app deve ler este valor.
 *
 * T-262: grava ao lado o id da assunção (trilha), para o fim exato e o "tocar".
 */
export async function setClienteAssumido(tenantId: string, assuncaoId?: string | null): Promise<void> {
  const jar = await cookies();
  jar.set(CLIENTE_ASSUMIDO_COOKIE, tenantId, OPCOES());
  if (assuncaoId) jar.set(ASSUNCAO_COOKIE, assuncaoId, OPCOES());
  else jar.delete(ASSUNCAO_COOKIE);
}

export async function clearClienteAssumido(): Promise<void> {
  const jar = await cookies();
  jar.delete(CLIENTE_ASSUMIDO_COOKIE);
  jar.delete(ASSUNCAO_COOKIE);
}

/** Id da assunção aberta neste navegador, se houver. */
export async function getAssuncaoId(): Promise<string | null> {
  return (await cookies()).get(ASSUNCAO_COOKIE)?.value ?? null;
}
