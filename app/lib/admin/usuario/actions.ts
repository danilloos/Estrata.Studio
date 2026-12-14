"use server";

import { revalidatePath } from "next/cache";
import { z } from "@/lib/zod";
import { createServerClient } from "@/lib/supabase-server";
import { createAdminClient } from "@/lib/supabase-admin";
import { logger } from "@/lib/logger";
import { NOME_PRODUTO } from "@/lib/brand";
import {
  notificarAcessoCancelado,
  notificarConvite,
  notificarObraAtribuida,
  notificarPerfilAlterado,
} from "@/lib/notifications/templates";
import { erroDeCampo } from "@/lib/form/field-errors";
import {
  convidarUsuarioSchema,
  membershipSchema,
  usuarioFormSchema,
  ROLE_LABEL,
  type UserRole,
} from "../schema";
import { NEGADO, type AdminActionState, type ConviteActionState } from "../_shared";
import { autorizar, podeAdministrar } from "@/lib/auth";
import { criarContaConvidada, gerarLinkConvite } from "./convite";
import { definirBloqueio, estadosDeAuth, removerUsuario } from "@/lib/neon/usuarios";
import { emailHmac } from "@/lib/conta/email_hmac";
import { contaCanceladaPorHmac } from "@/lib/conta/identidade";

/**
 * Actions de Usuário, membership e convite (T-79) — T-88 (T-76). Extraído de
 * `lib/admin/actions.ts` (902 linhas) na fatia 3 do T-53.
 *
 * O racional de autorização vale integralmente aqui: ver `../_shared.ts`.
 * `alvoNoTenant` é o passo 2 (confirmar que o alvo é do tenant efetivo) para
 * todas as actions deste arquivo.
 *
 * Convite é o único caminho de cadastro — nunca self-signup no login (alinhado
 * ao que `handle_new_user` exige: `tenant_id` em `app_metadata`, que só um
 * convite consegue prover).
 */

// ---------------------------------------------------------------------------
// Usuário
// ---------------------------------------------------------------------------

/**
 * Confirma que o usuário alvo é visível pela RLS — ou seja, é do tenant — e
 * que a conta não foi cancelada (`cancelada_em`): conta cancelada vale como
 * inexistente para o admin (§Conta-Cancelamento), senão revogar/bloquear
 * mexeria numa conta anonimizada (e revogar apagaria o `app_user`, levando
 * em cascata as atividades que o cancelamento preserva).
 */
async function alvoNoTenant(userId: string): Promise<boolean> {
  const supabase = await createServerClient();
  const { data } = await supabase
    .from("app_user")
    .select("id, cancelada_em")
    .eq("id", userId)
    .maybeSingle();
  return Boolean(data) && !data!.cancelada_em;
}

/**
 * Nome + e-mail do alvo, pra compor as notificações abaixo. `email` de
 * `app_user` pode estar desatualizado (é uma cópia, não a fonte de verdade
 * do GoTrue) — mas é o dado que a RLS já deixa o admin do tenant ler sem
 * precisar do client `service_role`, e é suficiente pro caso de uso
 * (endereçar o e-mail de notificação).
 */
async function buscarUsuarioParaNotificacao(
  userId: string
): Promise<{ nome: string; email: string } | null> {
  const supabase = await createServerClient();
  const { data } = await supabase
    .from("app_user")
    .select("nome, email")
    .eq("id", userId)
    .maybeSingle();
  if (!data?.email) return null;
  return { nome: (data.nome as string) ?? data.email, email: data.email };
}

/**
 * Edita nome e o flag de admin do tenant.
 *
 * Trava anti-lockout: ninguém pode remover o próprio `is_tenant_admin` se for
 * o último admin do tenant — sem isso, um clique deixa o cliente sem nenhum
 * administrador e só um superadmin (ou SQL direto) desfaz.
 */
export async function salvarUsuarioAction(
  userId: string,
  input: unknown
): Promise<AdminActionState> {
  const ctx = await autorizar();
  if (!podeAdministrar(ctx)) return NEGADO;
  if (!(await alvoNoTenant(userId))) return NEGADO;

  const parsed = usuarioFormSchema.safeParse(input);
  if (!parsed.success) return erroDeCampo<AdminActionState>(parsed.error);

  if (!parsed.data.is_tenant_admin) {
    const supabase = await createServerClient();
    const { data: admins } = await supabase
      .from("app_user")
      .select("id")
      .eq("is_tenant_admin", true);
    const restantes = (admins ?? []).filter((a) => a.id !== userId);
    if (restantes.length === 0) {
      return {
        ok: false,
        error:
          "Este é o último administrador do cliente — promova outro antes de remover o acesso.",
      };
    }
  }

  // Lido ANTES do update — é o "de" do diff que vai no e-mail de notificação.
  const antes = await buscarUsuarioParaNotificacao(userId);

  const admin = createAdminClient();
  const { error } = await admin
    .from("app_user")
    .update({
      nome: parsed.data.nome,
      is_tenant_admin: parsed.data.is_tenant_admin,
    })
    .eq("id", userId);

  if (error) {
    logger.error({ err: error }, "[admin.salvarUsuarioAction]");
    return { ok: false, error: "Falha ao salvar o usuário. Tente novamente; se persistir, contate o suporte." };
  }

  if (antes && antes.nome !== parsed.data.nome) {
    void notificarPerfilAlterado({
      email: antes.email,
      nome: parsed.data.nome,
      mudou: [{ campo: "Nome", de: antes.nome, para: parsed.data.nome }],
    });
  }

  revalidatePath("/admin/usuarios");
  return { ok: true };
}

/**
 * Bloqueia ou libera o acesso de um usuário.
 *
 * Implementado como `banned` do Neon Auth (§Migracao-Neon §3), não como
 * coluna `ativo` em `app_user`: bloqueio precisa valer no momento da
 * AUTENTICAÇÃO, antes de qualquer RLS rodar. Bloquear também apaga as
 * sessões abertas — o login seguinte já é recusado (403).
 */
export async function definirBloqueioUsuarioAction(
  userId: string,
  bloquear: boolean
): Promise<AdminActionState> {
  const ctx = await autorizar();
  if (!podeAdministrar(ctx)) return NEGADO;
  if (!(await alvoNoTenant(userId))) return NEGADO;

  if (bloquear && userId === ctx!.userId) {
    return { ok: false, error: "Você não pode bloquear a si mesmo." };
  }

  const alvo = await buscarUsuarioParaNotificacao(userId);

  const error = await definirBloqueio(userId, bloquear).then(
    () => null,
    (err: unknown) => err
  );

  if (error) {
    logger.error({ err: error }, "[admin.definirBloqueioUsuarioAction]");
    return { ok: false, error: "Falha ao alterar o acesso do usuário. Tente novamente; se persistir, contate o suporte." };
  }

  if (alvo) {
    void notificarAcessoCancelado({
      email: alvo.email,
      nome: alvo.nome,
      restaurado: !bloquear,
    });
  }

  revalidatePath("/admin/usuarios");
  return { ok: true };
}

/** Cria ou atualiza o papel do usuário num projeto (upsert da membership). */
export async function salvarMembershipAction(
  userId: string,
  input: unknown
): Promise<AdminActionState> {
  const ctx = await autorizar();
  if (!podeAdministrar(ctx)) return NEGADO;
  if (!(await alvoNoTenant(userId))) return NEGADO;

  const parsed = membershipSchema.safeParse(input);
  if (!parsed.success) return erroDeCampo<AdminActionState>(parsed.error);

  // O projeto também precisa ser do tenant — senão um admin poderia dar
  // acesso do próprio usuário a um projeto de outro cliente.
  const supabase = await createServerClient();
  const { data: projeto } = await supabase
    .from("projeto")
    .select("id, nome")
    .eq("id", parsed.data.projeto_id)
    .maybeSingle();
  if (!projeto) return NEGADO;

  const alvo = await buscarUsuarioParaNotificacao(userId);

  const admin = createAdminClient();
  const { error } = await admin.from("projeto_membership").upsert(
    {
      user_id: userId,
      projeto_id: parsed.data.projeto_id,
      role: parsed.data.role as UserRole,
    },
    { onConflict: "user_id,projeto_id" }
  );

  if (error) {
    logger.error({ err: error }, "[admin.salvarMembershipAction]");
    return { ok: false, error: "Falha ao salvar o acesso ao projeto. Tente novamente; se persistir, contate o suporte." };
  }

  if (alvo) {
    void notificarObraAtribuida({
      email: alvo.email,
      nome: alvo.nome,
      projetoNome: projeto.nome as string,
      papel: ROLE_LABEL[parsed.data.role],
    });
  }

  revalidatePath("/admin/usuarios");
  return { ok: true };
}

/** Remove o acesso do usuário a um projeto. */
export async function removerMembershipAction(
  userId: string,
  projetoId: string
): Promise<AdminActionState> {
  const ctx = await autorizar();
  if (!podeAdministrar(ctx)) return NEGADO;
  if (!(await alvoNoTenant(userId))) return NEGADO;

  const supabase = await createServerClient();
  const { data: projeto } = await supabase
    .from("projeto")
    .select("id")
    .eq("id", projetoId)
    .maybeSingle();
  if (!projeto) return NEGADO;

  const admin = createAdminClient();
  const { error } = await admin
    .from("projeto_membership")
    .delete()
    .eq("user_id", userId)
    .eq("projeto_id", projetoId);

  if (error) {
    logger.error({ err: error }, "[admin.removerMembershipAction]");
    return { ok: false, error: "Falha ao remover o acesso. Tente novamente; se persistir, contate o suporte." };
  }

  revalidatePath("/admin/usuarios");
  return { ok: true };
}

// ---------------------------------------------------------------------------
// Convite (T-79) — cadastro só entra no sistema por aqui, nunca por
// self-signup na tela de login (alinhado ao que `handle_new_user` exige:
// `tenant_id` em `app_metadata`, que só um convite consegue prover).
// ---------------------------------------------------------------------------

/** Falha de envio vira aviso + link para o admin copiar; sucesso não expõe o link. */
function resultadoConvite(enviado: boolean, actionLink: string): ConviteActionState {
  return enviado ? { ok: true } : { ok: true, emailEnviado: false, conviteLink: actionLink };
}

/**
 * Convida um novo usuário: cria a conta pendente (sem senha), gera o link de
 * ativação e envia por e-mail. Passos de Auth em `./convite.ts` (T-168).
 *
 * `admin.generateLink({type:'invite'})` NÃO envia e-mail sozinho (diferente
 * de `admin.inviteUserByEmail`, que grava metadata no lugar errado — ver
 * comentário em `lib/notifications/templates.ts`) — o link sai por
 * `notificarConvite` (Resend), não pelo SMTP nativo do Auth.
 *
 * O projeto+papel do convite viram a 1ª `projeto_membership` — um usuário
 * sem nenhum projeto não consegue fazer nada no sistema.
 */
export async function convidarUsuarioAction(
  input: unknown
): Promise<ConviteActionState> {
  const ctx = await autorizar();
  if (!podeAdministrar(ctx)) return NEGADO;
  if (!ctx!.tenantId) return NEGADO;

  const parsed = convidarUsuarioSchema.safeParse(input);
  if (!parsed.success) return erroDeCampo<AdminActionState>(parsed.error);

  // O projeto precisa ser do tenant efetivo — mesma trava de sempre.
  const supabase = await createServerClient();
  const [{ data: projeto }, { data: tenant }] = await Promise.all([
    supabase
      .from("projeto")
      .select("id, nome")
      .eq("id", parsed.data.projeto_id)
      .maybeSingle(),
    supabase.from("tenant").select("nome").eq("id", ctx!.tenantId).maybeSingle(),
  ]);
  if (!projeto) return NEGADO;

  // §Conta-Cancelamento §6: e-mail de conta cancelada não ganha segunda
  // identidade — a pessoa restaura a própria. Sem pepper o convite segue
  // (segredo ausente não trava o admin); o aviso não leva o e-mail.
  const hmac = emailHmac(parsed.data.email);
  if (!hmac) {
    logger.warn({ env: "CONTA_EMAIL_PEPPER" }, "[admin.convidarUsuarioAction] segredo ausente — checagem de conta cancelada pulada");
  } else {
    const cancelada = await contaCanceladaPorHmac(hmac).catch((err: { code?: string }) => {
      // Só o código: o `detail` do Postgres pode repetir o HMAC.
      logger.error({ code: err?.code }, "[admin.convidarUsuarioAction] conta_cancelada");
      return undefined;
    });
    if (cancelada === undefined) {
      return { ok: false, error: "Falha ao criar o convite. Tente novamente; se persistir, contate o suporte." };
    }
    if (cancelada) {
      return {
        ok: false,
        error:
          "Este e-mail pertence a uma conta cancelada. A pessoa pode restaurá-la em 'Restaurar conta' na tela de login.",
      };
    }
  }

  const admin = createAdminClient();

  const conta = await criarContaConvidada({
    email: parsed.data.email,
    nome: parsed.data.nome,
    tenantId: ctx!.tenantId,
  });
  if (!conta.ok) return { ok: false, error: conta.error };

  const link = await gerarLinkConvite(conta.userId);
  if (!link.ok) {
    return { ok: false, error: "Usuário criado, mas falhou ao gerar o link de convite." };
  }

  const { error: membershipError } = await admin.from("projeto_membership").upsert(
    {
      user_id: conta.userId,
      projeto_id: parsed.data.projeto_id,
      role: parsed.data.role as UserRole,
    },
    { onConflict: "user_id,projeto_id" }
  );

  if (membershipError) {
    logger.error({ err: membershipError }, "[admin.convidarUsuarioAction] membership");
    return { ok: false, error: "Usuário criado, mas falhou ao vincular o projeto." };
  }

  const enviado = await notificarConvite({
    email: parsed.data.email,
    tenantNome: (tenant?.nome as string | undefined) ?? NOME_PRODUTO,
    actionLink: link.actionLink,
    nome: parsed.data.nome,
    projetoNome: projeto.nome as string,
    papel: ROLE_LABEL[parsed.data.role],
  });

  revalidatePath("/admin/usuarios");
  return resultadoConvite(enviado, link.actionLink);
}

const userIdSchema = z.string().guid();

/**
 * Passo 2 do invariante de `../_shared.ts` para reenviar/revogar (T-168 C4):
 * o alvo precisa ser do tenant efetivo E estar com convite pendente.
 *
 * Tenant vem de `app_user.tenant_id` (lido sem RLS) e o estado de pendente do
 * Neon Auth (`estadosDeAuth`). Alvo inexistente vira NEGADO para não revelar
 * existência de conta alheia.
 */
async function conviteDoTenant(
  userId: string,
  tenantId: string
): Promise<{ ok: true; email: string } | { ok: false; state: AdminActionState }> {
  const admin = createAdminClient();
  const { data: appUser } = await admin
    .from("app_user")
    .select("tenant_id, cancelada_em")
    .eq("id", userId)
    .maybeSingle();
  const estado = (await estadosDeAuth([userId])).get(userId);
  // Conta cancelada = não encontrada (§Conta-Cancelamento): revogar apagaria o app_user.
  if (!appUser || appUser.cancelada_em || appUser.tenant_id !== tenantId || !estado?.email) {
    return { ok: false, state: NEGADO };
  }
  if (!estado.convitePendente) {
    return { ok: false, state: { ok: false, error: "Este usuário já ativou a conta." } };
  }
  return { ok: true, email: estado.email };
}

/** Gera um link de convite novo e reenvia pelo mesmo template do convite original. */
export async function reenviarConviteAction(userId: string): Promise<ConviteActionState> {
  const ctx = await autorizar();
  if (!podeAdministrar(ctx) || !ctx!.tenantId) return NEGADO;
  if (!userIdSchema.safeParse(userId).success) return { ok: false, error: "Usuário inválido." };

  const alvo = await conviteDoTenant(userId, ctx!.tenantId);
  if (!alvo.ok) return alvo.state;

  const link = await gerarLinkConvite(userId);
  if (!link.ok) return { ok: false, error: link.error };

  const supabase = await createServerClient();
  const { data: tenant } = await supabase
    .from("tenant")
    .select("nome")
    .eq("id", ctx!.tenantId)
    .maybeSingle();

  const enviado = await notificarConvite({
    email: alvo.email,
    tenantNome: (tenant?.nome as string | undefined) ?? NOME_PRODUTO,
    actionLink: link.actionLink,
  });

  revalidatePath("/admin/usuarios");
  return resultadoConvite(enviado, link.actionLink);
}

/**
 * Revoga convite apagando a conta nunca ativada — identidade, `app_user` e
 * `projeto_membership` (cascade) saem juntos. Conta ativa usa Bloquear, nunca isto.
 * `motivo` é a justificativa do ConfirmDialog (DS §10.3); sem tabela de
 * auditoria para conta que deixa de existir, fica registrada no log.
 */
export async function revogarConviteAction(
  userId: string,
  motivo?: string
): Promise<AdminActionState> {
  const ctx = await autorizar();
  if (!podeAdministrar(ctx) || !ctx!.tenantId) return NEGADO;
  if (!userIdSchema.safeParse(userId).success) return { ok: false, error: "Usuário inválido." };

  const alvo = await conviteDoTenant(userId, ctx!.tenantId);
  if (!alvo.ok) return alvo.state;

  const error = await removerUsuario(userId).then(
    () => null,
    (err: unknown) => err
  );
  if (error) {
    logger.error({ err: error }, "[admin.revogarConviteAction]");
    return {
      ok: false,
      error: "Falha ao revogar o convite. Tente novamente; se persistir, contate o suporte.",
    };
  }

  logger.info({ autor: ctx!.userId, alvo: userId, motivo }, "[admin.revogarConviteAction]");
  revalidatePath("/admin/usuarios");
  return { ok: true };
}
