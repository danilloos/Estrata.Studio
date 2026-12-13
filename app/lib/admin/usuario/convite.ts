import "server-only";

import { urlDaAplicacao } from "@/lib/app-url";
import { logger } from "@/lib/logger";
import { CONVITE_TTL_HORAS, criarUsuario, emitirTokenSenha } from "@/lib/neon/usuarios";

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
}: {
  email: string;
  nome: string;
  tenantId: string;
}): Promise<ContaConvidada> {
  try {
    const r = await criarUsuario({ email, nome, tenantId });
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
