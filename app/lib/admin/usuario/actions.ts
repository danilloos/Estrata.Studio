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
  notificarLinkSenhaGerado,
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
import {
  NEGADO,
  resultadoConvite,
  type AdminActionState,
  type ConviteActionState,
  type LinkSenhaActionState,
} from "../_shared";
import { autorizar, podeAdministrar } from "@/lib/auth";
import { urlDaAplicacao } from "@/lib/app-url";
import { classificarErroBanco } from "@/lib/db/erro";
import { criarContaConvidada, gerarLinkConvite, recusaPorContaCancelada } from "./convite";
import {
  RECUPERACAO_TTL_HORAS,
  definirBloqueio,
  emitirTokenSenha,
  estadosDeAuth,
  removerUsuario,
  type EstadoAuth,
} from "@/lib/neon/usuarios";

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
/**
 * Registra na trilha um evento de acesso sobre o alvo (0181/0186) ANTES do efeito. A função do banco é também a
 * autorização (administrador do cliente do alvo). Devolve `null` quando registrou; senão o estado para a action
 * devolver, sem ter feito o efeito. Nada de e-mail nem token vai no pedido.
 */
async function registrarEventoAntes(
  userId: string,
  evento:
    | "usuario_bloqueado"
    | "usuario_desbloqueado"
    | "convite_revogado"
    | "vinculo_projeto_incluido"
    | "vinculo_projeto_papel_alterado"
    | "vinculo_projeto_removido"
    | "administrador_promovido"
    | "administrador_rebaixado",
  justificativa: string | null,
  rotulo: string,
  vinculo?: { projeto: string; papel?: string; papelAntes?: string }
): Promise<AdminActionState | null> {
  const supabase = await createServerClient();
  const { error } = await supabase.rpc("registrar_evento_acesso", {
    p_alvo: userId,
    p_evento: evento,
    p_justificativa: justificativa,
    ...(vinculo
      ? {
          p_projeto: vinculo.projeto,
          ...(vinculo.papel ? { p_papel: vinculo.papel } : {}),
          ...(vinculo.papelAntes ? { p_papel_antes: vinculo.papelAntes } : {}),
        }
      : {}),
  });
  if (!error) return null;
  if (classificarErroBanco(error) === "rls") return NEGADO;
  if (error.code === "22023") {
    // O banco conferiu o estado e ele não sustenta o evento (outra pessoa mudou antes, ou o cliente ficaria sem
    // administrador ativo): nada foi alterado.
    logger.warn({ code: error.code }, `[admin.${rotulo}] estado não confere`);
    return { ok: false, error: "O estado do usuário mudou ou não permite esta alteração. Atualize a página e tente de novo. Nada foi alterado." };
  }
  logger.error({ code: error.code }, `[admin.${rotulo}] registro`);
  return { ok: false, error: "Não foi possível registrar a ação na trilha. Nada foi alterado; tente de novo." };
}

/** Papel atual do usuário num projeto (lido pelo dono do banco), ou null se não há vínculo. */
async function papelNoProjeto(userId: string, projetoId: string): Promise<string | null> {
  const { data } = await createAdminClient()
    .from("projeto_membership")
    .select("role")
    .eq("user_id", userId)
    .eq("projeto_id", projetoId)
    .maybeSingle();
  return (data?.role as string | undefined) ?? null;
}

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
  // 0191: promover ou rebaixar administrador do cliente deixa o AUTOR na trilha, ANTES de a marca mudar. Só a mudança da
  // marca gera evento (salvar o mesmo estado ou mudar só o nome não).
  const { data: atual } = await admin.from("app_user").select("is_tenant_admin").eq("id", userId).maybeSingle();
  const eraAdministrador = Boolean(atual?.is_tenant_admin);
  if (eraAdministrador !== parsed.data.is_tenant_admin) {
    const recusaAdmin = await registrarEventoAntes(
      userId,
      parsed.data.is_tenant_admin ? "administrador_promovido" : "administrador_rebaixado",
      null,
      "salvarUsuarioAction"
    );
    if (recusaAdmin) return recusaAdmin;
  }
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

  const recusa = await registrarEventoAntes(
    userId,
    bloquear ? "usuario_bloqueado" : "usuario_desbloqueado",
    null,
    "definirBloqueioUsuarioAction"
  );
  if (recusa) return recusa;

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
  // 0190: o evento com o autor vai ANTES do efeito; o tipo depende do vínculo que existe agora. Mesmo papel = nada muda.
  const papelAtual = await papelNoProjeto(userId, parsed.data.projeto_id);
  if (papelAtual !== parsed.data.role) {
    const recusa = await registrarEventoAntes(
      userId,
      papelAtual ? "vinculo_projeto_papel_alterado" : "vinculo_projeto_incluido",
      null,
      "salvarMembershipAction",
      { projeto: parsed.data.projeto_id, papel: parsed.data.role, ...(papelAtual ? { papelAntes: papelAtual } : {}) }
    );
    if (recusa) return recusa;
  }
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
  // 0190: evento com o autor ANTES de apagar, com o papel que o usuário tinha (sem vínculo, não há o que registrar).
  const papelAtual = await papelNoProjeto(userId, projetoId);
  if (papelAtual) {
    const recusa = await registrarEventoAntes(userId, "vinculo_projeto_removido", null, "removerMembershipAction", {
      projeto: projetoId,
      papelAntes: papelAtual,
    });
    if (recusa) return recusa;
  }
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
  const recusa = await recusaPorContaCancelada(parsed.data.email, "admin.convidarUsuarioAction");
  if (recusa) return { ok: false, error: recusa };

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

  // 0190: o primeiro vínculo do convite também deixa o autor na trilha, ANTES de gravar.
  const recusaVinculo = await registrarEventoAntes(conta.userId, "vinculo_projeto_incluido", null, "convidarUsuarioAction", {
    projeto: parsed.data.projeto_id,
    papel: parsed.data.role,
  });
  if (recusaVinculo) {
    return { ok: false, error: "Usuário criado, mas não foi possível registrar nem gravar o vínculo com o projeto. Vincule pelo cadastro do usuário." };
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
async function contaDoTenant(userId: string, tenantId: string): Promise<(EstadoAuth & { email: string }) | null> {
  const admin = createAdminClient();
  const { data: appUser } = await admin
    .from("app_user")
    .select("tenant_id, cancelada_em")
    .eq("id", userId)
    .maybeSingle();
  const estado = (await estadosDeAuth([userId])).get(userId);
  // Conta cancelada = não encontrada (§Conta-Cancelamento): revogar apagaria o app_user.
  if (!appUser || appUser.cancelada_em || appUser.tenant_id !== tenantId || !estado?.email) return null;
  return { ...estado, email: estado.email };
}

async function conviteDoTenant(
  userId: string,
  tenantId: string
): Promise<{ ok: true; email: string } | { ok: false; state: AdminActionState }> {
  const estado = await contaDoTenant(userId, tenantId);
  if (!estado) return { ok: false, state: NEGADO };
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
 * `motivo` é a justificativa do ConfirmDialog (DS §10.3). O registro na trilha
 * (`convite_revogado`, com o nome do alvo e o motivo) é gravado ANTES de apagar a
 * conta (0186); o log leva só os ids.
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

  const justificativa = motivo?.trim() || null;
  if (justificativa && justificativa.length > 500) {
    return { ok: false, error: "O motivo passa de 500 caracteres. Encurte o texto." };
  }
  const recusa = await registrarEventoAntes(userId, "convite_revogado", justificativa, "revogarConviteAction");
  if (recusa) return recusa;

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

// ---------------------------------------------------------------------------
// Link de nova senha gerado pelo administrador (0181)
// ---------------------------------------------------------------------------

const justificativaLinkSchema = z.string().trim().min(1).max(500);

/**
 * O administrador gera um link para OUTRA pessoa criar uma nova senha (o "esqueci a senha" sem depender do e-mail).
 * É vetor de tomada de conta, então:
 *  - ordem: PRIMEIRO `registrar_evento_acesso` (que também é a autorização no banco: só administrador do cliente do
 *    alvo; recusa outro cliente, conta cancelada e administrador da plataforma), DEPOIS o token. Se o token falhar,
 *    o registro fica: é verdade que o administrador tentou. A trilha nunca fica sem o autor;
 *  - o link é do MESMO tipo do "esqueci a senha" (1 hora, uso único) e invalida os anteriores (`emitirTokenSenha`);
 *    as sessões abertas da pessoa seguem; a senha só muda quando ela usar o link;
 *  - o link só existe na resposta desta chamada. Nunca vai para log, auditoria nem erro; o log leva só os ids;
 *  - a própria conta e a conta com convite pendente (nunca definiu senha) ficam de fora: para elas há o
 *    "esqueci a senha" / "reenviar convite".
 * Outro administrador do mesmo cliente é alvo permitido (decisão do dono). Alvo administrador da PLATAFORMA, não.
 * O aviso por e-mail ao alvo não leva o link e, se falhar, não impede a geração.
 */
export async function gerarLinkSenhaUsuarioAction(
  userId: string,
  justificativa: string
): Promise<LinkSenhaActionState> {
  const ctx = await autorizar();
  if (!podeAdministrar(ctx) || !ctx!.tenantId) return NEGADO;
  if (!userIdSchema.safeParse(userId).success) return { ok: false, error: "Usuário inválido." };
  const motivo = justificativaLinkSchema.safeParse(justificativa);
  if (!motivo.success) return { ok: false, error: "Escreva a justificativa (até 500 caracteres)." };
  if (userId === ctx!.userId) {
    return { ok: false, error: "Para a sua conta, use “Esqueci a senha” ou troque a senha no perfil." };
  }

  const alvo = await contaDoTenant(userId, ctx!.tenantId);
  if (!alvo) return NEGADO;
  if (alvo.convitePendente) {
    return { ok: false, error: "Esta pessoa ainda não criou a senha. Reenvie o convite." };
  }

  const ids = { autor: ctx!.userId, alvo: userId };
  let origem: string;
  try {
    origem = urlDaAplicacao();
  } catch {
    logger.error(ids, "[admin.gerarLinkSenhaUsuarioAction] endereço da instalação não configurado");
    return { ok: false, error: "Não foi possível gerar o link. Nada foi gerado; contate o suporte." };
  }

  const supabase = await createServerClient();
  const { error: registroErro } = await supabase.rpc("registrar_evento_acesso", {
    p_alvo: userId,
    p_evento: "link_senha_gerado",
    p_justificativa: motivo.data,
  });
  if (registroErro) {
    if (classificarErroBanco(registroErro) === "rls") return NEGADO;
    logger.error({ ...ids, code: registroErro.code }, "[admin.gerarLinkSenhaUsuarioAction] registro");
    return { ok: false, error: "Não foi possível registrar o pedido. Nada foi gerado; tente de novo." };
  }

  let token: string;
  try {
    token = await emitirTokenSenha(userId, RECUPERACAO_TTL_HORAS);
  } catch (err) {
    // Só o código: a mensagem do driver pode carregar o texto da consulta.
    logger.error({ ...ids, code: (err as { code?: string })?.code }, "[admin.gerarLinkSenhaUsuarioAction] emitir token");
    return { ok: false, error: "O pedido foi registrado, mas não foi possível gerar o link. Tente de novo." };
  }

  const avisado = await notificarLinkSenhaGerado({ email: alvo.email });
  if (!avisado) logger.warn(ids, "[admin.gerarLinkSenhaUsuarioAction] aviso por e-mail ao usuário não enviado");
  logger.info(ids, "[admin.gerarLinkSenhaUsuarioAction]");

  return { ok: true, link: `${origem}/recuperar-senha/nova?token=${encodeURIComponent(token)}` };
}
