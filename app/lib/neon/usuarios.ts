import "server-only";

import { randomBytes, randomUUID } from "node:crypto";
import type { Sql, TransactionSql } from "postgres";
import { adminSql } from "@/lib/supabase-admin";

/**
 * Gestão de usuários do Neon Managed Better Auth por SQL — SPECS
 * §Migracao-Neon §3, fase M3.
 *
 * As tabelas do Auth (`neon_auth.user/account/session/verification`) vivem
 * no NOSSO banco. Provado no branch de spike (2026-10-04):
 *   - usuário criado por INSERT, com id escolhido por nós, sem senha;
 *   - token de redefinição inserido em `verification`
 *     (`identifier = 'reset-password:<token>'`, `value = <userId>`) é aceito
 *     por `/reset-password`, que cria a credencial na hora;
 *   - `banned = true` + apagar sessões barra o login (403); `false` libera;
 *   - DELETE no usuário apaga conta e sessões em cascata.
 * Por isso convite e recuperação de senha não usam e-mail nem webhook do
 * Neon: o app gera o token, monta o link e manda pelo Resend.
 */

export const CONVITE_TTL_HORAS = 24;
export const RECUPERACAO_TTL_HORAS = 1;

export async function emailJaCadastrado(email: string): Promise<boolean> {
  const sql = adminSql();
  const rows = await sql`select 1 from neon_auth."user" where lower(email) = lower(${email}) limit 1`;
  return rows.length > 0;
}

export async function buscarUsuarioPorEmail(email: string): Promise<{ id: string; email: string } | null> {
  const sql = adminSql();
  const [u] = await sql`select id::text as id, email from neon_auth."user" where lower(email) = lower(${email}) and banned is not true limit 1`;
  return u ? { id: u.id as string, email: u.email as string } : null;
}

/** Conexão ou transação do `postgres`: os passos de escrita abaixo valem para as duas. */
export type Conexao = Sql | TransactionSql;

/**
 * Os dois inserts da conta nova (identidade sem senha + `app_user`). Quem chama
 * abre a transação — `criarUsuario` (convite) e o comando de primeira instalação
 * (`lib/instalacao/primeira.ts`) usam este mesmo passo.
 */
export async function inserirIdentidade(
  db: Conexao,
  params: { id: string; email: string; nome: string; tenantId: string; isTenantAdmin?: boolean },
): Promise<void> {
  await db`insert into neon_auth."user" (id, name, email, "emailVerified", "createdAt", "updatedAt", role, banned)
           values (${params.id}, ${params.nome}, ${params.email}, false, now(), now(), 'user', false)`;
  await db`insert into public.app_user (id, tenant_id, nome, email, is_tenant_admin)
           values (${params.id}, ${params.tenantId}, ${params.nome}, ${params.email}, ${params.isTenantAdmin ?? false})`;
}

/**
 * Cria a identidade (sem senha) e a linha de `app_user` na mesma transação.
 * `db`: transação do chamador (ex.: cliente novo + administrador); sem ela abre a sua.
 * `isTenantAdmin` só marca administrador DA EMPRESA; poder de plataforma nunca passa por aqui.
 */
export async function criarUsuario(params: {
  email: string;
  nome: string;
  tenantId: string;
  id?: string;
  isTenantAdmin?: boolean;
  db?: Conexao;
}): Promise<{ ok: true; userId: string } | { ok: false; jaExiste: boolean }> {
  if (await emailJaCadastrado(params.email)) return { ok: false, jaExiste: true };
  const id = params.id ?? randomUUID();
  const dados = { id, email: params.email, nome: params.nome, tenantId: params.tenantId, isTenantAdmin: params.isTenantAdmin };
  if (params.db) await inserirIdentidade(params.db, dados);
  else await adminSql().begin(async (tx) => inserirIdentidade(tx, dados));
  return { ok: true, userId: id };
}

/**
 * Token de uso único para definir/redefinir senha. É credencial — nunca logar.
 * T-273 (DECISÃO-107): emitir um novo apaga os anteriores do mesmo usuário
 * (convite e recuperação) na mesma transação — só o último e-mail vale.
 */
export async function emitirTokenSenha(userId: string, ttlHoras: number): Promise<string> {
  const sql = adminSql();
  let token = "";
  await sql.begin(async (tx) => {
    token = await inserirTokenSenha(tx, userId, ttlHoras);
  });
  return token;
}

/** O passo de escrita do token, dentro de uma transação já aberta (usado também pela primeira instalação). */
export async function inserirTokenSenha(db: Conexao, userId: string, ttlHoras: number): Promise<string> {
  const token = randomBytes(24).toString("base64url");
  await db`delete from neon_auth.verification where value = ${userId} and identifier like ${"reset-password:%"}`;
  await db`insert into neon_auth.verification (id, identifier, value, "expiresAt", "createdAt", "updatedAt")
           values (${randomUUID()}, ${`reset-password:${token}`}, ${userId},
                   now() + make_interval(hours => ${ttlHoras}), now(), now())`;
  return token;
}

/**
 * Marca do erro "bloquear deixaria o cliente sem administrador que consegue entrar". A action lê `codigo` (valor literal
 * `ultimo_admin_que_entra`); não é classe para que os mocks dos testes deste módulo não quebrem.
 */
async function garantirOutroAdministradorQueEntra(tx: TransactionSql, userId: string): Promise<void> {
  const [t] = await tx`select tenant_id::text as tenant from public.app_user where id = ${userId}`;
  if (!t) return;
  // MESMA trava por cliente de `definir_administrador_cliente` (0194): bloquear e rebaixar ao mesmo tempo se enfileiram, e a
  // segunda confere o estado que a primeira deixou.
  await tx`select pg_advisory_xact_lock(hashtextextended(${"administrador:" + t.tenant}, 0))`;
  const [a] = await tx`select is_tenant_admin from public.app_user where id = ${userId}`;
  if (!a?.is_tenant_admin) return;
  const [r] = await tx`
    select exists (
      select 1 from public.app_user o
       where o.tenant_id = ${t.tenant}::uuid and o.is_tenant_admin and o.cancelada_em is null and o.id <> ${userId}
         and public.administrador_pode_entrar(o.id)) as resta`;
  if (!r?.resta) throw Object.assign(new Error("último administrador que entra"), { codigo: "ultimo_admin_que_entra" });
}

/**
 * Bloquear um administrador do cliente exige que sobre OUTRO que consegue entrar (0194). Liberar não confere nada.
 */
export async function definirBloqueio(userId: string, bloquear: boolean): Promise<void> {
  const sql = adminSql();
  await sql.begin(async (tx) => {
    if (bloquear) await garantirOutroAdministradorQueEntra(tx, userId);
    await tx`update neon_auth."user" set banned = ${bloquear}, "banReason" = ${bloquear ? "bloqueado no /admin" : null}, "updatedAt" = now() where id = ${userId}`;
    if (bloquear) await tx`delete from neon_auth.session where "userId" = ${userId}`;
  });
}

/** Apaga identidade + `app_user` (memberships saem por cascade da FK de app_user). */
export async function removerUsuario(userId: string): Promise<void> {
  const sql = adminSql();
  await sql.begin(async (tx) => {
    await tx`delete from public.app_user where id = ${userId}`;
    await tx`delete from neon_auth."user" where id = ${userId}`;
  });
}

export type EstadoAuth = {
  email: string | null;
  bloqueado: boolean;
  ultimoAcesso: string | null;
  convitePendente: boolean;
  conviteEnviadoEm: string | null;
};

/**
 * Convite pendente = conta que nunca entrou (sem nenhuma sessão criada e sem
 * credencial definida). `ultimoAcesso` = sessão mais recente.
 */
export async function estadosDeAuth(ids: string[]): Promise<Map<string, EstadoAuth>> {
  const mapa = new Map<string, EstadoAuth>();
  if (ids.length === 0) return mapa;
  const sql = adminSql();
  const rows = await sql`
    select u.id::text as id, u.email, coalesce(u.banned, false) as banido, u."createdAt" as criado_em,
           (select max(s."createdAt") from neon_auth.session s where s."userId" = u.id) as ultimo,
           exists (select 1 from neon_auth.account a where a."userId" = u.id and a.password is not null) as tem_senha,
           (select max(v."createdAt") from neon_auth.verification v where v.value = u.id::text) as ultimo_link
      from neon_auth."user" u
     where u.id = any(${ids}::uuid[])`;
  for (const r of rows) {
    const pendente = !r.tem_senha && !r.ultimo;
    mapa.set(r.id as string, {
      email: (r.email as string) ?? null,
      bloqueado: Boolean(r.banido),
      ultimoAcesso: pendente || !r.ultimo ? null : new Date(r.ultimo as string).toISOString(),
      convitePendente: pendente,
      conviteEnviadoEm: r.ultimo_link
        ? new Date(r.ultimo_link as string).toISOString()
        : new Date(r.criado_em as string).toISOString(),
    });
  }
  return mapa;
}
