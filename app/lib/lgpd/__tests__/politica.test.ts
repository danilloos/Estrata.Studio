/**
 * T-269: política por cliente — schema do formulário, paridade com os CHECK da migration 0148 e a action.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { baseSql, literaisDaRestricao } from "@/lib/__tests__/base_sql";

const m = vi.hoisted(() => ({
  ctx: null as null | { userId: string; tenantId: string | null; isTenantAdmin: boolean; isPlatformAdmin: boolean },
  inserts: [] as Record<string, unknown>[],
  erro: null as null | { code?: string; message?: string },
}));

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/logger", () => ({ logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn() } }));
vi.mock("@/lib/auth", () => ({
  autorizar: async () => m.ctx,
  podeAdministrar: (c: typeof m.ctx) => Boolean(c && (c.isTenantAdmin || c.isPlatformAdmin)),
}));
vi.mock("@/lib/supabase-server", () => ({
  createServerClient: async () => ({
    from: () => ({ insert: async (row: Record<string, unknown>) => (m.inserts.push(row), { error: m.erro }) }),
  }),
}));

import {
  PoliticaSchema, POLITICA_TEXTO_MAX, POLITICA_TEXTO_MIN, POLITICA_TIPOS, POLITICA_URL_MAX,
  POLITICA_EMAIL_MAX, POLITICA_NOME_MAX, POLITICA_NOME_MIN,
} from "../politica";
import { salvarPoliticaAction } from "../politica_actions";

const SQL = baseSql();
const ok = { canal_email: "lgpd@acme.com", encarregado_nome: "Maria Souza" };

describe("PoliticaSchema", () => {
  it("link: só https, sem espaço", () => {
    expect(PoliticaSchema.safeParse({ tipo: "link", url: "https://acme.com/priv", ...ok }).success).toBe(true);
    for (const url of ["http://acme.com", "javascript:alert(1)", "ftp://x.com", "https://a b.com", "acme.com", ""]) {
      expect(PoliticaSchema.safeParse({ tipo: "link", url, ...ok }).success).toBe(false);
    }
  });

  it("texto: tamanho entre os limites; e-mail e Encarregado válidos", () => {
    const texto = "x".repeat(POLITICA_TEXTO_MIN);
    expect(PoliticaSchema.safeParse({ tipo: "texto", texto, ...ok }).success).toBe(true);
    expect(PoliticaSchema.safeParse({ tipo: "texto", texto: "curto", ...ok }).success).toBe(false);
    expect(PoliticaSchema.safeParse({ tipo: "texto", texto: "x".repeat(POLITICA_TEXTO_MAX + 1), ...ok }).success).toBe(false);
    expect(PoliticaSchema.safeParse({ tipo: "texto", texto, canal_email: "sem-arroba", encarregado_nome: "Maria" }).success).toBe(false);
    expect(PoliticaSchema.safeParse({ tipo: "texto", texto, canal_email: "a@b.com", encarregado_nome: "M" }).success).toBe(false);
    expect(PoliticaSchema.safeParse({ tipo: "outro", ...ok }).success).toBe(false);
  });
});

describe("paridade com os CHECK de tenant_politica_privacidade", () => {
  it("tipos, limites de URL, texto, e-mail e nome", () => {
    expect(literaisDaRestricao("tpp_tipo_ck")).toEqual([...POLITICA_TIPOS]);
    expect(SQL).toContain(`char_length(url) <= ${POLITICA_URL_MAX}`);
    expect(SQL).toContain(`(char_length(texto) >= ${POLITICA_TEXTO_MIN}) AND (char_length(texto) <= ${POLITICA_TEXTO_MAX})`);
    expect(SQL).toContain(`char_length(canal_email) <= ${POLITICA_EMAIL_MAX}`);
    expect(SQL).toContain(
      `char_length(btrim(encarregado_nome)) >= ${POLITICA_NOME_MIN}) AND (char_length(btrim(encarregado_nome)) <= ${POLITICA_NOME_MAX}`
    );
    expect(SQL).toContain("^https://");
  });
});

describe("salvarPoliticaAction", () => {
  beforeEach(() => {
    m.ctx = { userId: "u1", tenantId: "t1", isTenantAdmin: true, isPlatformAdmin: false };
    m.inserts.length = 0;
    m.erro = null;
  });

  it("admin do cliente grava uma versão do próprio cliente (link)", async () => {
    const r = await salvarPoliticaAction({ tipo: "link", url: "https://acme.com/p", ...ok });
    expect(r.ok).toBe(true);
    expect(m.inserts[0]).toMatchObject({ tenant_id: "t1", tipo: "link", url: "https://acme.com/p", texto: null, canal_email: ok.canal_email });
  });

  it("membro comum e anônimo são negados, sem gravar", async () => {
    m.ctx = { userId: "u2", tenantId: "t1", isTenantAdmin: false, isPlatformAdmin: false };
    expect((await salvarPoliticaAction({ tipo: "link", url: "https://a.com", ...ok })).ok).toBe(false);
    m.ctx = null;
    expect((await salvarPoliticaAction({ tipo: "link", url: "https://a.com", ...ok })).ok).toBe(false);
    expect(m.inserts).toHaveLength(0);
  });

  it("entrada inválida devolve erro por campo, sem gravar", async () => {
    const r = await salvarPoliticaAction({ tipo: "link", url: "http://x.com", ...ok });
    expect(r.ok).toBe(false);
    expect(m.inserts).toHaveLength(0);
  });

  it("erro do banco é classificado por SQLSTATE (42501 → sem permissão)", async () => {
    m.erro = { code: "42501", message: "qualquer texto" };
    const r = await salvarPoliticaAction({ tipo: "texto", texto: "x".repeat(30), ...ok });
    expect(r).toEqual({ ok: false, error: "Sem permissão para esta operação." });
  });
});
