import type { Sql, TransactionSql } from "postgres";

/**
 * Regra única do "último administrador que consegue entrar" (migration 0195), para os três atos que tiram um
 * administrador do cliente: rebaixar, bloquear e cancelar a conta.
 *
 * A regra e a trava por cliente moram no BANCO (`exigir_outro_administrador_que_entra`, `resta_administrador_que_entra`);
 * aqui só se chama a função, se traduz o erro dela e se escolhe a frase. Sem conexão própria: quem chama passa a transação
 * do ato, para a trava durar até o fim dela.
 */

type Conexao = Sql | TransactionSql;

export type AtoUltimoAdministrador = "rebaixar" | "bloquear" | "cancelar";

const DEPOIS_DE: Record<AtoUltimoAdministrador, string> = {
  rebaixar: "retirar o papel de administrador",
  bloquear: "bloquear o acesso",
  cancelar: "cancelar a conta",
};

/** A frase única da recusa. Só o ato muda no meio dela. */
export function fraseUltimoAdministrador(ato: AtoUltimoAdministrador): string {
  return (
    "Este é o último administrador que consegue entrar neste cliente. " +
    `Promova outra pessoa a administrador, ou libere/reenvie o convite de quem já é, antes de ${DEPOIS_DE[ato]}. ` +
    "Nada foi alterado."
  );
}

/** Quando o banco não consegue ler os dados do login (55000), a recusa vale para os três atos. */
export const FRASE_LOGIN_INDISPONIVEL =
  "Não foi possível conferir o serviço de login agora. Por segurança, nada foi alterado. Tente de novo em instantes.";

export const CODIGO_ULTIMO_ADMIN = "ultimo_admin_que_entra";
export const CODIGO_LOGIN_INDISPONIVEL = "login_indisponivel";

/** O cliente ficaria sem administrador que consegue entrar (22023) — a transação foi desfeita. */
export class UltimoAdminError extends Error {
  readonly codigo = CODIGO_ULTIMO_ADMIN;
  constructor() {
    super("último admin ativo do tenant");
    this.name = "UltimoAdminError";
  }
}

/** O banco não conseguiu ler os dados do login (55000) — a transação foi desfeita. */
export class LoginIndisponivelError extends Error {
  readonly codigo = CODIGO_LOGIN_INDISPONIVEL;
  constructor() {
    super("dados do login indisponíveis");
    this.name = "LoginIndisponivelError";
  }
}

function traduzir(err: unknown): unknown {
  const code = typeof err === "object" && err !== null && "code" in err ? String((err as { code: unknown }).code) : undefined;
  if (code === "22023") return new UltimoAdminError();
  if (code === "55000") return new LoginIndisponivelError();
  return err;
}

/**
 * Trava o cliente do alvo e recusa se o alvo é administrador e não sobra outro que consiga entrar. Chamar DENTRO da
 * transação que muda o estado (a trava dura até o fim dela). Alvo que não é administrador passa sem consultar o login.
 */
export async function exigirOutroAdministradorQueEntra(db: Conexao, userId: string): Promise<void> {
  try {
    await db`select public.exigir_outro_administrador_que_entra(${userId}::uuid)`;
  } catch (err) {
    throw traduzir(err);
  }
}

/** Conferência rápida, sem trava (ex.: antes de pedir a senha): sobra outro administrador que consegue entrar? */
export async function restaAdministradorQueEntra(db: Conexao, tenantId: string, userId: string): Promise<boolean> {
  try {
    const [r] = await db`select public.resta_administrador_que_entra(${tenantId}::uuid, ${userId}::uuid) as resta`;
    return Boolean(r?.resta);
  } catch (err) {
    throw traduzir(err);
  }
}
