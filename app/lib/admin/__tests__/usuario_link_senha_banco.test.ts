import { describe, it, expect, vi, beforeAll, afterAll, beforeEach } from "vitest";

/**
 * Prova em banco REAL de `gerarLinkSenhaUsuarioAction` (0181): registro com autor, token novo de 1 hora, tokens
 * anteriores do alvo apagados (os dos outros ficam), sessões do alvo intactas, e as recusas sem escrever nada.
 * Só roda com `TESTE_BANCO_CLIENTE=1` e `DATABASE_URL_ADMIN` apontando para um Postgres descartável, migrado
 * (`db/tools/migrate.sh`) e com o esquema `neon_auth` (stand-in em `db/tests/fixtures/neon_auth_standin.sql`).
 * Fora disso é pulado: a suíte normal não usa banco. Rodar:
 *   TESTE_BANCO_CLIENTE=1 DATABASE_URL_ADMIN=postgresql://… npx vitest run --pool=forks <este arquivo>
 * Simulados: quem chama (`autorizar`), o envio de e-mail, o endereço da instalação e o log (capturado).
 * REAIS: `registrar_evento_acesso` (chamada pela sessão do administrador, papel `authenticated`, com a RLS e a
 * checagem de dentro do banco), `emitirTokenSenha`, `estadosDeAuth`, a leitura de `app_user` pelo dono.
 * Valores falsos: nenhum e-mail, token ou link real.
 */

const rodar = process.env.TESTE_BANCO_CLIENTE === "1" && Boolean(process.env.DATABASE_URL_ADMIN);

const h = vi.hoisted(() => ({
  ator: "" as string,
  tenantDoAtor: "" as string,
  aviso: vi.fn(),
  logs: [] as unknown[][],
}));

vi.mock("@/lib/auth", () => ({
  autorizar: async () => ({ userId: h.ator, tenantId: h.tenantDoAtor, isTenantAdmin: true, isPlatformAdmin: false }),
  podeAdministrar: (c: { isTenantAdmin: boolean; isPlatformAdmin: boolean } | null) =>
    Boolean(c && (c.isTenantAdmin || c.isPlatformAdmin)),
}));
// O registro vai ao banco de verdade, como `authenticated` com o JWT de quem chama (o mesmo que a Data API faria).
vi.mock("@/lib/supabase-server", async () => {
  const { adminSql } = await import("@/lib/supabase-admin");
  return {
    createServerClient: async () => ({
      rpc: async (nome: string, a: { p_alvo: string; p_evento: string; p_justificativa: string | null }) => {
        if (nome !== "registrar_evento_acesso") throw new Error(`rpc inesperada: ${nome}`);
        try {
          const rows = await adminSql().begin(async (tx) => {
            await tx`select set_config('request.jwt.claims', ${JSON.stringify({ role: "authenticated", sub: h.ator })}, true)`;
            await tx`set local role authenticated`;
            return tx`select * from public.registrar_evento_acesso(${a.p_alvo}::uuid, ${a.p_evento}, ${a.p_justificativa})`;
          });
          return { data: [...rows], error: null };
        } catch (e) {
          const err = e as { code?: string; message?: string };
          return { data: null, error: { code: err.code, message: err.message } };
        }
      },
    }),
  };
});
vi.mock("@/lib/notifications/templates", () => ({
  notificarConvite: vi.fn(),
  notificarAcessoCancelado: vi.fn(),
  notificarObraAtribuida: vi.fn(),
  notificarPerfilAlterado: vi.fn(),
  notificarLinkSenhaGerado: (...a: unknown[]) => h.aviso(...a),
}));
vi.mock("@/lib/app-url", () => ({ urlDaAplicacao: () => "https://app.exemplo.test" }));
vi.mock("@/lib/logger", () => {
  const reg = (...a: unknown[]) => void h.logs.push(a);
  return { logger: { error: reg, warn: reg, info: reg, debug: reg } };
});
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

import { gerarLinkSenhaUsuarioAction } from "../usuario/actions";
import { adminSql } from "@/lib/supabase-admin";

const T_A = "aaaaaaaa-0000-4000-8000-00000000000a";
const T_B = "bbbbbbbb-0000-4000-8000-00000000000b";
const U = (n: number) => `cccccccc-0000-4000-8000-${String(n).padStart(12, "0")}`;
const ADMIN = U(1); // administrador do cliente A
const OUTRO_ADMIN = U(2); // outro administrador do cliente A
const ALVO = U(3); // usuário comum do cliente A, com senha e sessão
const DE_B = U(4); // usuário do cliente B
const PLATAFORMA = U(5); // administrador da plataforma (app_user no cliente A)
const CANCELADA = U(6); // conta cancelada do cliente A
const PENDENTE = U(7); // convite pendente do cliente A (sem senha, sem sessão)
const PEDIDO = "Sem acesso ao e-mail";
const TOKEN_ANTIGO = "TOKEN-ANTIGO-FALSO";
const TOKEN_DE_OUTRO = "TOKEN-DE-OUTRO-FALSO";

const num = async (consulta: Promise<{ n: number }[]>) => (await consulta)[0].n;

async function semear() {
  const sql = adminSql();
  await sql`truncate neon_auth.verification, neon_auth.session, neon_auth.account`;
  await sql`delete from public.auditoria`;
  await sql`delete from public.platform_admin`;
  await sql`delete from public.app_user`;
  await sql`delete from neon_auth."user"`;
  await sql`insert into public.tenant (id, nome, slug, status) values
    (${T_A}, 'Cliente A Exemplo', 'cliente-a-exemplo', 'ativo'), (${T_B}, 'Cliente B Exemplo', 'cliente-b-exemplo', 'ativo')
    on conflict (id) do nothing`;
  const usuarios: [string, string, string, boolean, boolean][] = [
    // id, nome, tenant, é admin do cliente, cancelada
    [ADMIN, "Admin A", T_A, true, false],
    [OUTRO_ADMIN, "Outro Admin A", T_A, true, false],
    [ALVO, "Alvo Comum", T_A, false, false],
    [DE_B, "Usuário B", T_B, false, false],
    [PLATAFORMA, "Admin Plataforma", T_A, false, false],
    [CANCELADA, "Conta Cancelada", T_A, false, true],
    [PENDENTE, "Convite Pendente", T_A, false, false],
  ];
  for (const [id, nome, tenant, admin, cancelada] of usuarios) {
    const email = `${id.slice(-3)}@cliente.test`;
    await sql`insert into neon_auth."user" (id, name, email, "emailVerified") values (${id}, ${nome}, ${email}, true)`;
    await sql`insert into public.app_user (id, tenant_id, nome, email, is_tenant_admin, cancelada_em)
              values (${id}, ${tenant}, ${nome}, ${email}, ${admin}, ${cancelada ? new Date() : null})`;
    if (id !== PENDENTE) {
      await sql`insert into neon_auth.account (id, "accountId", "providerId", "userId", password)
                values (gen_random_uuid(), ${id}, 'credential', ${id}, 'hash-falso')`;
      await sql`insert into neon_auth.session (id, "expiresAt", token, "userId")
                values (gen_random_uuid(), now() + interval '1 day', ${`sessao-falsa-${id}`}, ${id})`;
    }
  }
  await sql`insert into public.platform_admin (id) values (${PLATAFORMA})`;
  await sql`insert into neon_auth.verification (id, identifier, value, "expiresAt")
            values (gen_random_uuid(), ${`reset-password:${TOKEN_ANTIGO}`}, ${ALVO}, now() + interval '30 minutes'),
                   (gen_random_uuid(), ${`reset-password:${TOKEN_DE_OUTRO}`}, ${DE_B}, now() + interval '30 minutes')`;
}

describe.skipIf(!rodar)("gerarLinkSenhaUsuarioAction em banco real", () => {
  beforeAll(async () => {
    await semear();
  });
  afterAll(async () => {
    await adminSql().end({ timeout: 5 });
  });
  beforeEach(async () => {
    h.ator = ADMIN;
    h.tenantDoAtor = T_A;
    h.aviso.mockReset().mockResolvedValue(true);
    h.logs.length = 0;
    await semear();
  });

  const eventos = (sql = adminSql()) => num(sql`select count(*)::int n from public.auditoria where acao = 'EVENTO'`);
  const tokens = (sql = adminSql()) => num(sql`select count(*)::int n from neon_auth.verification where identifier like 'reset-password:%'`);

  it("sucesso: registro com autor e cliente, token de 1 hora, anteriores do alvo apagados, sessões intactas", async () => {
    const sql = adminSql();
    const r = await gerarLinkSenhaUsuarioAction(ALVO, PEDIDO);
    expect(r.ok).toBe(true);
    const link = r.link as string;
    expect(link.startsWith("https://app.exemplo.test/recuperar-senha/nova?token=")).toBe(true);
    const token = decodeURIComponent(link.split("token=")[1]);

    // Registro: uma linha, autor = quem chamou, cliente = o do alvo, entidade = o alvo; sem token nem link.
    const linhas = await sql`select tenant_id, user_id, entidade_tipo, entidade_id, acao, antes, depois, ts
                               from public.auditoria where acao = 'EVENTO'`;
    expect(linhas).toHaveLength(1);
    expect(linhas[0]).toMatchObject({ tenant_id: T_A, user_id: ADMIN, entidade_tipo: "app_user", entidade_id: ALVO, antes: null });
    expect(linhas[0].depois).toEqual({ evento: "link_senha_gerado", alvo_nome: "Alvo Comum", justificativa: PEDIDO });
    expect(JSON.stringify(linhas[0])).not.toContain(token);

    // Token: o do link, do tipo "esqueci a senha", válido por cerca de 1 hora; o antigo do alvo saiu; o de outro ficou.
    const [novo] = await sql`select value, extract(epoch from ("expiresAt" - now()))::int as segundos
                              from neon_auth.verification where identifier = ${`reset-password:${token}`}`;
    expect(novo.value).toBe(ALVO);
    expect(novo.segundos).toBeGreaterThan(55 * 60);
    expect(novo.segundos).toBeLessThanOrEqual(60 * 60);
    expect(await num(sql`select count(*)::int n from neon_auth.verification where value = ${ALVO}`)).toBe(1);
    expect(await num(sql`select count(*)::int n from neon_auth.verification where identifier = ${`reset-password:${TOKEN_ANTIGO}`}`)).toBe(0);
    expect(await num(sql`select count(*)::int n from neon_auth.verification where identifier = ${`reset-password:${TOKEN_DE_OUTRO}`}`)).toBe(1);

    // A senha não mudou e as sessões do alvo seguem abertas.
    expect(await num(sql`select count(*)::int n from neon_auth.session where "userId" = ${ALVO}`)).toBe(1);
    expect(await num(sql`select count(*)::int n from neon_auth.account where "userId" = ${ALVO} and password = 'hash-falso'`)).toBe(1);

    // Aviso ao alvo sem o link; log só com ids.
    expect(h.aviso).toHaveBeenCalledWith({ email: expect.stringMatching(/@cliente\.test$/) });
    expect(JSON.stringify(h.aviso.mock.calls)).not.toContain(token);
    const log = JSON.stringify(h.logs);
    expect(log).not.toContain(token);
    expect(log).not.toContain("recuperar-senha");
    expect(log).not.toContain(PEDIDO);
  });

  it("outro administrador do MESMO cliente é alvo permitido (decisão do dono)", async () => {
    const r = await gerarLinkSenhaUsuarioAction(OUTRO_ADMIN, PEDIDO);
    expect(r.ok).toBe(true);
    expect(await eventos()).toBe(1);
  });

  it("segundo link do mesmo alvo invalida o primeiro; dois registros ficam na trilha", async () => {
    const a = await gerarLinkSenhaUsuarioAction(ALVO, PEDIDO);
    const b = await gerarLinkSenhaUsuarioAction(ALVO, "outra tentativa");
    const tA = decodeURIComponent((a.link as string).split("token=")[1]);
    const tB = decodeURIComponent((b.link as string).split("token=")[1]);
    const sql = adminSql();
    expect(await num(sql`select count(*)::int n from neon_auth.verification where identifier = ${`reset-password:${tA}`}`)).toBe(0);
    expect(await num(sql`select count(*)::int n from neon_auth.verification where identifier = ${`reset-password:${tB}`}`)).toBe(1);
    expect(await eventos()).toBe(2);
  });

  it.each([
    ["usuário de outro cliente", () => DE_B],
    ["administrador da PLATAFORMA (escalada)", () => PLATAFORMA],
    ["conta cancelada", () => CANCELADA],
    ["usuário que não existe", () => U(99)],
  ])("%s: negado, nada escrito (sem registro, sem token novo, token antigo intacto, sem aviso)", async (_n, alvo) => {
    const sql = adminSql();
    const antes = await tokens();
    const r = await gerarLinkSenhaUsuarioAction(alvo(), PEDIDO);
    expect(r).toEqual({ ok: false, error: "Sem permissão para esta operação." });
    expect(r.link).toBeUndefined();
    expect(await eventos()).toBe(0);
    expect(await tokens()).toBe(antes);
    expect(await num(sql`select count(*)::int n from neon_auth.verification where identifier = ${`reset-password:${TOKEN_ANTIGO}`}`)).toBe(1);
    expect(h.aviso).not.toHaveBeenCalled();
  });

  it("convite pendente e a própria conta: recusa clara, nada escrito", async () => {
    const pendente = await gerarLinkSenhaUsuarioAction(PENDENTE, PEDIDO);
    expect(pendente.ok).toBe(false);
    expect(pendente.error).toMatch(/reenvie o convite/i);
    const propria = await gerarLinkSenhaUsuarioAction(ADMIN, PEDIDO);
    expect(propria.ok).toBe(false);
    expect(await eventos()).toBe(0);
    expect(await tokens()).toBe(2);
  });

  it("quem não é administrador do cliente: o BANCO recusa mesmo se a checagem do aplicativo falhar", async () => {
    // O app é enganado (diz que o ator é admin), mas a sessão no banco é de um usuário comum: 42501, nada escrito.
    h.ator = ALVO;
    const r = await gerarLinkSenhaUsuarioAction(OUTRO_ADMIN, PEDIDO);
    expect(r).toEqual({ ok: false, error: "Sem permissão para esta operação." });
    expect(await eventos()).toBe(0);
    expect(await num(adminSql()`select count(*)::int n from neon_auth.verification where value = ${OUTRO_ADMIN}`)).toBe(0);
    expect(await num(adminSql()`select count(*)::int n from neon_auth.verification where identifier = ${`reset-password:${TOKEN_ANTIGO}`}`)).toBe(1);
  });
});
