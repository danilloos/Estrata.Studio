import "server-only";

import { urlDaAplicacao } from "@/lib/app-url";
import { logger } from "@/lib/logger";
import { CONVITE_TTL_HORAS, criarUsuario, emitirTokenSenha, type Conexao } from "@/lib/neon/usuarios";
import { emailHmac } from "@/lib/conta/email_hmac";
import { contaCanceladaPorHmac } from "@/lib/conta/identidade";

/**
 * §Conta-Cancelamento §6: e-mail de conta cancelada não ganha segunda identidade —
 * a pessoa restaura a própria. Devolve a frase de recusa, ou `null` se o convite pode seguir.
 * Sem pepper o convite segue (segredo ausente não trava o admin); o aviso não leva o e-mail.
 */
export async function recusaPorContaCancelada(email: string, origem: string): Promise<string | null> {
  const hmac = emailHmac(email);
  if (!hmac) {
    logger.warn({ env: "CONTA_EMAIL_PEPPER" }, `[${origem}] segredo ausente — checagem de conta cancelada pulada`);
    return null;
  }
  const cancelada = await contaCanceladaPorHmac(hmac).catch((err: { code?: string }) => {
    // Só o código: o `detail` do Postgres pode repetir o HMAC.
    logger.error({ code: err?.code }, `[${origem}] conta_cancelada`);
    return undefined;
  });
  if (cancelada === undefined) return "Falha ao criar o convite. Tente novamente; se persistir, contate o suporte.";
  if (cancelada) {
    return "Este e-mail pertence a uma conta cancelada. A pessoa pode restaurá-la em 'Restaurar conta' na tela de login.";
  }
  return null;
}

/**
 * Passos de Auth do convite (T-168, §T-168-Convites; reescrito na M3 da
 * migração, §Migracao-Neon §3) — compartilhados por `convidarUsuarioAction`
 * e pelo reenvio.
 *
 * Conta nasce PENDENTE (identidade no Neon Auth sem senha + `app_user`, na
 * mesma transação). O link carrega um token de uso único que o próprio app
 * emite; `/convite` troca o token por uma senha (`/reset-password` do Neon
 * Auth cria a credencial). Pendente = nunca definiu senha nem entrou.
 */

export type ContaConvidada =
  | { ok: true; userId: string }
  | { ok: false; error: string; jaExiste?: boolean };

export type LinkConvite = { ok: true; actionLink: string } | { ok: false; error: string };

export async function criarContaConvidada({
  email,
  nome,
  tenantId,
  isTenantAdmin,
  db,
}: {
  email: string;
  nome: string;
  tenantId: string;
  /** Administrador DA EMPRESA (nunca da plataforma). */
  isTenantAdmin?: boolean;
  /** Transação do chamador, quando a conta nasce junto de outra escrita. */
  db?: Conexao;
}): Promise<ContaConvidada> {
  try {
    const r = await criarUsuario({ email, nome, tenantId, isTenantAdmin, db });
    if (!r.ok) return { ok: false, error: "Já existe uma conta com este e-mail.", jaExiste: true };
    return { ok: true, userId: r.userId };
  } catch (err) {
    logger.error({ err }, "[admin.convite] criarUsuario");
    return {
      ok: false,
      error: "Falha ao criar o convite. Tente novamente; se persistir, contate o suporte.",
    };
  }
}

/** O link que o convite entrega: endereço da instalação + `/convite?token=`. É credencial — nunca logar. */
export function montarLinkConvite(token: string): string {
  return `${urlDaAplicacao()}/convite?token=${encodeURIComponent(token)}`;
}

/** Repetível enquanto a conta estiver pendente (reenvio). O link é credencial — nunca logar. */
export async function gerarLinkConvite(userId: string): Promise<LinkConvite> {
  try {
    const token = await emitirTokenSenha(userId, CONVITE_TTL_HORAS);
    return { ok: true, actionLink: montarLinkConvite(token) };
  } catch (err) {
    logger.error({ err }, "[admin.convite] emitirTokenSenha");
    return { ok: false, error: "Falha ao gerar o link de convite." };
  }
}
