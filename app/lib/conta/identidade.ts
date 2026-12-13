import "server-only";

import { adminSql } from "@/lib/supabase-admin";

/**
 * SQL de identidade do cancelamento e da restauração da própria conta —
 * SPECS-Pavicycle.studio.md §Conta-Cancelamento §3/§5.
 *
 * Tudo pela conexão do dono do banco (`adminSql`): `conta_cancelada` não tem
 * policy nem grant (deny-all para authenticated/anon), e `neon_auth.*` só o
 * dono escreve. Cancelamento é LÓGICO (§2): o `id` fica — as FKs de usuário
 * apontam para `app_user` e um DELETE apagaria/anularia a atividade dele.
 *
 * Os parâmetros (e-mail, HMAC) são credencial/PII: nada aqui loga; quem
 * chama loga só o código do erro.
 */

export type ContaAtiva = { email: string; tenantId: string; isTenantAdmin: boolean };

/** E-mail da identidade (fonte de verdade), tenant e flag de admin — só conta não cancelada. */
export async function lerConta(userId: string): Promise<ContaAtiva | null> {
  const sql = adminSql();
  const [r] = await sql`
    select u.email, a.tenant_id::text as tenant_id, a.is_tenant_admin
      from public.app_user a
      join neon_auth."user" u on u.id = a.id
     where a.id = ${userId} and a.cancelada_em is null
     limit 1`;
  if (!r) return null;
  return {
    email: r.email as string,
    tenantId: r.tenant_id as string,
    isTenantAdmin: Boolean(r.is_tenant_admin),
  };
}

export async function ehPlatformAdmin(userId: string): Promise<boolean> {
  const sql = adminSql();
  const [r] = await sql`select exists (select 1 from public.platform_admin where id = ${userId}) as existe`;
  return Boolean(r?.existe);
}

/**
 * Guarda do último admin (§3.2): outro admin do tenant, ativo (não cancelado
 * e identidade não banida), que não seja o próprio usuário. Checagem rápida
 * antes da senha; a definitiva roda com trava dentro de `cancelarIdentidade`.
 */
export async function outroAdminAtivo(tenantId: string, userId: string): Promise<boolean> {
  const sql = adminSql();
  const [r] = await sql`
    select exists (
      select 1 from public.app_user a
        join neon_auth."user" u on u.id = a.id
       where a.tenant_id = ${tenantId} and a.is_tenant_admin and a.cancelada_em is null
         and u.banned is not true and a.id <> ${userId}
    ) as existe`;
  return Boolean(r?.existe);
}

/** Cancelar deixaria o tenant sem admin ativo — a transação foi desfeita. */
export class UltimoAdminError extends Error {
  constructor() {
    super("último admin ativo do tenant");
    this.name = "UltimoAdminError";
  }
}

/**
 * Anonimiza a conta numa transação (§3.3): guarda o HMAC do e-mail, apaga os
 * dados pessoais de `app_user`, tira os acessos (memberships e spot-check) e
 * desativa a identidade (e-mail placeholder, banida, sem sessão, sem
 * credencial, sem token).
 *
 * Primeiro trava (`for update`) os admins ativos do tenant e refaz a guarda do
 * último admin: dois admins cancelando ao mesmo tempo serializam aqui, e o
 * segundo vê o primeiro já cancelado → `UltimoAdminError` (rollback).
 */
export async function cancelarIdentidade(userId: string, hmac: string): Promise<void> {
  const sql = adminSql();
  await sql.begin(async (tx) => {
    const admins = await tx`
      select a.id::text as id
        from public.app_user a
        join neon_auth."user" u on u.id = a.id
       where a.tenant_id = (select tenant_id from public.app_user where id = ${userId})
         and a.is_tenant_admin and a.cancelada_em is null and u.banned is not true
         for update of a`;
    const ehAdmin = admins.some((r) => r.id === userId);
    if (ehAdmin && admins.length < 2) throw new UltimoAdminError();

    await tx`insert into public.conta_cancelada (user_id, email_hmac) values (${userId}, ${hmac})`;
    await tx`update public.app_user
                set nome = 'Usuário excluído', email = null, cargo = null, setor = null,
                    is_tenant_admin = false, cancelada_em = now()
              where id = ${userId}`;
    await tx`delete from public.projeto_membership where user_id = ${userId}`;
    await tx`delete from public.spot_check_acesso where user_id = ${userId}`;
    await tx`update neon_auth."user"
                set email = 'cancelada+' || id::text || '@contas.invalid', name = '', banned = true,
                    "banReason" = 'conta cancelada', "updatedAt" = now()
              where id = ${userId}`;
    await tx`delete from neon_auth.session where "userId" = ${userId}`;
    await tx`delete from neon_auth.account where "userId" = ${userId}`;
    await tx`delete from neon_auth.verification where value = ${userId}`;
  });
}

export async function contaCanceladaPorHmac(hmac: string): Promise<{ userId: string } | null> {
  const sql = adminSql();
  const [r] = await sql`select user_id::text as user_id from public.conta_cancelada where email_hmac = ${hmac} limit 1`;
  return r ? { userId: r.user_id as string } : null;
}

/**
 * Confere (§5.2) se a restauração pode seguir: a identidade ainda está banida
 * e nenhuma outra identidade (ativa ou bloqueada) usa o e-mail — senão `false`
 * e o chamador não emite token. NÃO grava nada (T-191c): o e-mail em claro só
 * entra na identidade na conclusão (`reativarIdentidade`); o `/reset-password`
 * resolve o usuário pelo token (`verification.value` = id), não pelo e-mail.
 */
export async function prepararRestauracao(userId: string, email: string): Promise<boolean> {
  const sql = adminSql();
  const rows = await sql`
    select u.id from neon_auth."user" u
     where u.id = ${userId} and u.banned is true
       and not exists (
         select 1 from neon_auth."user" o where lower(o.email) = lower(${email}) and o.id <> ${userId}
       )`;
  return rows.length > 0;
}

/**
 * Token `reset-password:` vigente de uma conta cancelada → id + HMAC do e-mail
 * cancelado, para a action conferir o e-mail digitado na conclusão (§5.3).
 */
export async function alvoDaRestauracao(token: string): Promise<{ userId: string; emailHmac: string } | null> {
  const sql = adminSql();
  const [r] = await sql`
    select u.id::text as id, c.email_hmac
      from neon_auth.verification v
      join neon_auth."user" u on u.id::text = v.value
      join public.conta_cancelada c on c.user_id = u.id
     where v.identifier = ${`reset-password:${token}`} and v."expiresAt" > now()
     limit 1`;
  return r ? { userId: r.id as string, emailHmac: r.email_hmac as string } : null;
}

/**
 * Reativa a conta (§5.3) numa transação. NÃO devolve `projeto_membership`
 * (decisão do usuário, §1): o admin do cliente reconcede os acessos.
 *
 * É aqui que o e-mail em claro volta à identidade (T-191c), com a guarda de
 * unicidade refeita: se outra identidade tomou o e-mail desde o pedido, nada é
 * atualizado → `Error("email_em_uso")` e a transação é desfeita.
 */
export async function reativarIdentidade(userId: string, email: string, nome: string): Promise<void> {
  const sql = adminSql();
  await sql.begin(async (tx) => {
    const reativada = await tx`
      update neon_auth."user"
         set email = ${email}, banned = false, "banReason" = null, name = ${nome}, "updatedAt" = now()
       where id = ${userId}
         and not exists (
           select 1 from neon_auth."user" o where lower(o.email) = lower(${email}) and o.id <> ${userId}
         )
      returning id`;
    if (reativada.length === 0) throw new Error("email_em_uso");
    await tx`update public.app_user set email = ${email}, nome = ${nome}, cancelada_em = null
              where id = ${userId}`;
    await tx`delete from public.conta_cancelada where user_id = ${userId}`;
    // Outros links de restauração ainda vigentes deixam de valer.
    await tx`delete from neon_auth.verification where value = ${userId}`;
  });
}
