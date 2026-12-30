import { describe, it, expect, vi, beforeAll, afterAll } from "vitest";

/**
 * Prova em banco REAL de `criarTenantAction` (cliente + administrador da empresa numa
 * transação). Só roda com `TESTE_BANCO_CLIENTE=1` e `DATABASE_URL_ADMIN` apontando para um
 * Postgres descartável, migrado e com o esquema `neon_auth` (stand-in em
 * `db/tests/fixtures/neon_auth_standin.sql`). Fora disso é pulado: a suíte normal não usa banco.
 * Receita: criar banco, `db/tools/migrate.sh`, aplicar o stand-in, e rodar este arquivo com
 * `TESTE_BANCO_CLIENTE=1 DATABASE_URL_ADMIN=postgresql://… npx vitest run --pool=forks <este arquivo>`.
 * Simulados: só quem chama (administrador da plataforma) e o envio de e-mail.
 */

const rodar = process.env.TESTE_BANCO_CLIENTE === "1" && Boolean(process.env.DATABASE_URL_ADMIN);

const m = vi.hoisted(() => ({ notificarConvite: vi.fn() }));
vi.mock("@/lib/supabase-server", () => ({
  createServerClient: () =>
    Promise.resolve({
      auth: { getUser: () => Promise.resolve({ data: { user: { id: "22222222-2222-2222-2222-222222222222" } } }) },
      rpc: () => Promise.resolve({ data: true, error: null }),
      from: (t: string) => ({
        select: () => ({
          eq: () => ({ maybeSingle: () => Promise.resolve({ data: { is_tenant_admin: false } }) }),
          maybeSingle: () => Promise.resolve({ data: { id: t } }),
        }),
      }),
    }),
}));
vi.mock("@/lib/notifications/templates", () => ({
  notificarConvite: m.notificarConvite,
  notificarAcessoCancelado: vi.fn(),
  notificarObraAtribuida: vi.fn(),
  notificarPerfilAlterado: vi.fn(),
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

import { criarTenantAction } from "../tenant/actions";
import { adminSql } from "@/lib/supabase-admin";

const num = async (consulta: Promise<{ n: number }[]>) => (await consulta)[0].n;

describe.skipIf(!rodar)("criarTenantAction em banco real", () => {
  beforeAll(() => {
    m.notificarConvite.mockResolvedValue(true);
  });
  afterAll(async () => {
    await adminSql().end({ timeout: 5 });
  });

  const A = { nome: "Concessionária Exemplo", slug: "concessionaria-exemplo", cnpj: "", admin_nome: "Ana Exemplo", admin_email: "ana@exemplo.com.br" };

  it("cria cliente e administrador SÓ da empresa: sem plataforma, sem projeto, com link", async () => {
    const sql = adminSql();
    const r = await criarTenantAction(A);
    expect(r).toEqual({ ok: true });
    expect(await num(sql`select count(*)::int n from public.tenant where slug = ${A.slug}`)).toBe(1);
    expect(
      await num(sql`select count(*)::int n from public.app_user u join public.tenant t on t.id = u.tenant_id
                     where t.slug = ${A.slug} and u.email = ${A.admin_email} and u.is_tenant_admin`),
    ).toBe(1);
    expect(await num(sql`select count(*)::int n from public.platform_admin`)).toBe(0);
    expect(await num(sql`select count(*)::int n from public.projeto_membership`)).toBe(0);
    expect(await num(sql`select count(*)::int n from neon_auth.verification where identifier like 'reset-password:%'`)).toBe(1);
    expect(m.notificarConvite).toHaveBeenCalledTimes(1);
  });

  it("e-mail que já tem conta: recusa e NENHUM cliente novo fica gravado", async () => {
    const sql = adminSql();
    const antes = await num(sql`select count(*)::int n from public.tenant`);
    m.notificarConvite.mockClear();
    const r = await criarTenantAction({ ...A, nome: "Construtora Exemplo", slug: "construtora-exemplo" });
    expect(r.ok).toBe(false);
    expect(r.error).toBe("Já existe uma conta com este e-mail.");
    expect(await num(sql`select count(*)::int n from public.tenant`)).toBe(antes);
    expect(await num(sql`select count(*)::int n from public.tenant where slug = 'construtora-exemplo'`)).toBe(0);
    expect(await num(sql`select count(*)::int n from neon_auth."user"`)).toBe(1);
    expect(m.notificarConvite).not.toHaveBeenCalled();
  });

  it("slug repetido com e-mail novo: recusa e não deixa a conta do administrador", async () => {
    const sql = adminSql();
    const r = await criarTenantAction({ ...A, admin_email: "bruno@exemplo.com.br" });
    expect(r.ok).toBe(false);
    expect(r.fieldErrors?.slug).toBe("Slug já em uso.");
    expect(await num(sql`select count(*)::int n from neon_auth."user" where email = 'bruno@exemplo.com.br'`)).toBe(0);
    expect(await num(sql`select count(*)::int n from public.app_user where email = 'bruno@exemplo.com.br'`)).toBe(0);
  });

  it("segundo cliente com e-mail novo: cria, e continua ninguém com poder de plataforma", async () => {
    const sql = adminSql();
    const r = await criarTenantAction({
      nome: "Construtora Exemplo", slug: "construtora-exemplo", cnpj: "", admin_nome: "Bruno Exemplo", admin_email: "bruno@exemplo.com.br",
    });
    expect(r).toEqual({ ok: true });
    expect(await num(sql`select count(*)::int n from public.tenant`)).toBe(2);
    expect(await num(sql`select count(*)::int n from public.platform_admin`)).toBe(0);
  });
});
