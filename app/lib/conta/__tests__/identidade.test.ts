import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * SQL de identidade do cancelamento/restauração — SPECS-Pavicycle.studio.md
 * §Conta-Cancelamento §3/§5. Fake do `adminSql()` registra cada query (texto
 * normalizado + parâmetros) para provar a anonimização completa e a
 * transação única.
 */

type Query = { text: string; values: unknown[]; tx: boolean };
const m = vi.hoisted(() => ({
  queries: [] as { text: string; values: unknown[]; tx: boolean }[],
  respostas: [] as unknown[][],
  begins: 0,
}));

function fakeSql(tx: boolean) {
  const fn = (strings: TemplateStringsArray, ...values: unknown[]) => {
    m.queries.push({ text: strings.join("$").replace(/\s+/g, " ").trim(), values, tx });
    return Promise.resolve(m.respostas.shift() ?? []);
  };
  return fn;
}

vi.mock("@/lib/supabase-admin", () => ({
  adminSql: () => {
    const sql = fakeSql(false) as unknown as Record<string, unknown>;
    sql.begin = async (cb: (tx: unknown) => Promise<unknown>) => {
      m.begins += 1;
      return cb(fakeSql(true));
    };
    return sql;
  },
}));

import {
  alvoDaRestauracao,
  cancelarIdentidade,
  contaCanceladaPorHmac,
  ehPlatformAdmin,
  lerConta,
  outroAdminAtivo,
  prepararRestauracao,
  reativarIdentidade,
  UltimoAdminError,
} from "../identidade";

const ID = "11111111-1111-1111-1111-111111111111";
const achar = (re: RegExp) => m.queries.find((q: Query) => re.test(q.text));

beforeEach(() => {
  m.queries = [];
  m.respostas = [];
  m.begins = 0;
});

const OUTRO = "22222222-2222-2222-2222-222222222222";

describe("cancelarIdentidade — anonimização em uma transação", () => {
  it("trava os admins ativos do tenant antes de tudo (guarda do último admin sem corrida)", async () => {
    m.respostas = [[{ id: ID }, { id: OUTRO }]];
    await cancelarIdentidade(ID, "hmac-abc");

    const trava = m.queries[0];
    expect(trava.tx).toBe(true);
    expect(trava.text).toContain("for update");
    expect(trava.text).toContain("is_tenant_admin");
    expect(trava.text).toContain("cancelada_em is null");
    expect(trava.text).toContain("banned is not true");
    expect(trava.values).toEqual([ID]);
  });

  it("último admin ativo: aborta com UltimoAdminError, nada é gravado", async () => {
    m.respostas = [[{ id: ID }]];

    await expect(cancelarIdentidade(ID, "hmac-abc")).rejects.toBeInstanceOf(UltimoAdminError);
    expect(m.queries).toHaveLength(1);
  });

  it("usuário que não é admin cancela mesmo com o tenant sem admin", async () => {
    m.respostas = [[]];
    await cancelarIdentidade(ID, "hmac-abc");
    expect(achar(/insert into public\.conta_cancelada/)).toBeDefined();
  });

  it("grava o HMAC e apaga os dados pessoais de app_user e da identidade", async () => {
    m.respostas = [[{ id: ID }, { id: OUTRO }]];
    await cancelarIdentidade(ID, "hmac-abc");

    expect(m.begins).toBe(1);
    expect(m.queries.every((q) => q.tx)).toBe(true);
    // Acesso de spot-check também sai — restaurar não pode devolvê-lo (§1).
    expect(achar(/delete from public\.spot_check_acesso where user_id = \$/)?.values).toEqual([ID]);

    const ins = achar(/insert into public\.conta_cancelada/);
    expect(ins?.values).toEqual([ID, "hmac-abc"]);

    const app = achar(/update public\.app_user/)!;
    expect(app.text).toContain("nome = 'Usuário excluído'");
    expect(app.text).toContain("email = null");
    expect(app.text).toContain("cargo = null");
    expect(app.text).toContain("setor = null");
    expect(app.text).toContain("is_tenant_admin = false");
    expect(app.text).toContain("cancelada_em = now()");
    expect(app.values).toEqual([ID]);

    expect(achar(/delete from public\.projeto_membership where user_id = \$/)?.values).toEqual([ID]);

    const auth = achar(/update neon_auth\."user"/)!;
    expect(auth.text).toContain("'cancelada+' ||");
    expect(auth.text).toContain("@contas.invalid'");
    expect(auth.text).toContain("name = ''");
    expect(auth.text).toContain("banned = true");
    expect(auth.text).toContain(`"banReason" = 'conta cancelada'`);

    expect(achar(/delete from neon_auth\.session where "userId" = \$/)?.values).toEqual([ID]);
    expect(achar(/delete from neon_auth\.account where "userId" = \$/)?.values).toEqual([ID]);
    expect(achar(/delete from neon_auth\.verification where value = \$/)?.values).toEqual([ID]);
  });
});

describe("restauração", () => {
  it("contaCanceladaPorHmac acha pelo HMAC", async () => {
    m.respostas = [[{ user_id: ID }]];
    expect(await contaCanceladaPorHmac("h")).toEqual({ userId: ID });
    expect(achar(/from public\.conta_cancelada where email_hmac = \$/)?.values).toEqual(["h"]);
  });

  it("contaCanceladaPorHmac sem linha → null", async () => {
    expect(await contaCanceladaPorHmac("h")).toBeNull();
  });

  it("prepararRestauracao só confere (identidade banida, e-mail sem outro dono) — NÃO grava o e-mail (T-191c)", async () => {
    m.respostas = [[{ id: ID }]];
    expect(await prepararRestauracao(ID, "ana@x.com")).toBe(true);
    expect(m.queries).toHaveLength(1);
    const q = m.queries[0];
    expect(q.text).toMatch(/^select /);
    expect(q.text).not.toMatch(/\b(update|insert|delete)\b/);
    expect(q.text).toContain("banned is true");
    expect(q.text).toContain("not exists");
    expect(q.values).toContain("ana@x.com");
    expect(q.values).toContain(ID);
  });

  it("prepararRestauracao sem linha → false", async () => {
    expect(await prepararRestauracao(ID, "ana@x.com")).toBe(false);
  });

  it("alvoDaRestauracao exige token vigente e conta_cancelada; devolve o HMAC, nunca o e-mail", async () => {
    m.respostas = [[{ id: ID, email_hmac: "hmac-abc" }]];
    expect(await alvoDaRestauracao("tok")).toEqual({ userId: ID, emailHmac: "hmac-abc" });
    const q = m.queries[0];
    expect(q.text).not.toContain("u.email");
    expect(q.text).toContain("join public.conta_cancelada");
    expect(q.text).toContain(`"expiresAt" > now()`);
    expect(q.values).toEqual(["reset-password:tok"]);
  });

  it("alvoDaRestauracao sem linha → null", async () => {
    expect(await alvoDaRestauracao("tok")).toBeNull();
  });

  it("reativarIdentidade desbane, devolve e-mail/nome e apaga conta_cancelada numa transação", async () => {
    m.respostas = [[{ id: ID }]];
    await reativarIdentidade(ID, "ana@x.com", "Ana");

    expect(m.begins).toBe(1);
    expect(m.queries.every((q) => q.tx)).toBe(true);
    const auth = achar(/update neon_auth\."user"/)!;
    expect(auth.text).toContain("banned = false");
    expect(auth.text).toContain(`"banReason" = null`);
    // T-191c: o e-mail em claro entra na identidade só aqui, com guarda de unicidade.
    expect(auth.text).toContain("set email = $");
    expect(auth.text).toContain("not exists");
    expect(auth.text).toContain("returning id");
    expect(auth.values).toEqual(["ana@x.com", "Ana", ID, "ana@x.com", ID]);
    const app = achar(/update public\.app_user/)!;
    expect(app.text).toContain("cancelada_em = null");
    expect(app.values).toEqual(["ana@x.com", "Ana", ID]);
    expect(achar(/delete from public\.conta_cancelada where user_id = \$/)?.values).toEqual([ID]);
    // Tokens que sobraram (outro pedido de restauração) morrem na reativação.
    expect(achar(/delete from neon_auth\.verification where value = \$/)?.values).toEqual([ID]);
    // Restaurar NÃO devolve acessos (§1): nada de projeto_membership.
    expect(achar(/projeto_membership/)).toBeUndefined();
  });
});

describe("reativarIdentidade — e-mail tomado no meio do caminho (T-191c)", () => {
  it("nenhuma linha atualizada → email_em_uso, e nada mais é gravado (rollback)", async () => {
    m.respostas = [[]];

    await expect(reativarIdentidade(ID, "ana@x.com", "Ana")).rejects.toThrow("email_em_uso");
    expect(m.queries).toHaveLength(1);
    expect(m.queries[0].tx).toBe(true);
  });
});

describe("guardas", () => {
  it("lerConta devolve e-mail da identidade, tenant e flag de admin (só conta ativa)", async () => {
    m.respostas = [[{ email: "ana@x.com", tenant_id: "t1", is_tenant_admin: true }]];
    expect(await lerConta(ID)).toEqual({ email: "ana@x.com", tenantId: "t1", isTenantAdmin: true });
    expect(m.queries[0].text).toContain("cancelada_em is null");
  });

  it("lerConta sem linha → null", async () => {
    expect(await lerConta(ID)).toBeNull();
  });

  it("outroAdminAtivo ignora o próprio usuário, contas canceladas e identidades banidas", async () => {
    m.respostas = [[{ existe: true }]];
    expect(await outroAdminAtivo("t1", ID)).toBe(true);
    const q = m.queries[0];
    expect(q.text).toContain("is_tenant_admin");
    expect(q.text).toContain("cancelada_em is null");
    expect(q.text).toContain("banned is not true");
    expect(q.text).toContain("id <> $");
    expect(q.values).toEqual(["t1", ID]);
  });

  it("ehPlatformAdmin consulta platform_admin", async () => {
    m.respostas = [[{ existe: false }]];
    expect(await ehPlatformAdmin(ID)).toBe(false);
    expect(m.queries[0].text).toContain("public.platform_admin");
  });
});
