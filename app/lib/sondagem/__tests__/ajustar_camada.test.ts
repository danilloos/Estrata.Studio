import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * `ajustarCamada` (T-193 Task 8): ajuste manual da correlação do perfil longitudinal.
 * Tudo pelo client RLS — nenhuma escrita pela conexão do dono.
 */

type Resp = { data: unknown; error: unknown };
const h = vi.hoisted(() => ({
  // resposta por "tabela:select" e "tabela:update"
  resp: {} as Record<string, Resp>,
  updates: [] as { tabela: string; patch: Record<string, unknown>; eqs: [string, unknown][] }[],
  adminUsado: false,
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/logger", () => ({ logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn() } }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => ({ id: "u1" }), autorizar: vi.fn(), podeAdministrar: vi.fn() }));
vi.mock("@/lib/supabase-admin", () => ({
  createAdminClient: () => {
    h.adminUsado = true;
    return {};
  },
  adminSql: () => {
    h.adminUsado = true;
    return {};
  },
}));

function cadeia(tabela: string) {
  let modo = "select";
  let patch: Record<string, unknown> | null = null;
  const eqs: [string, unknown][] = [];
  const c: Record<string, unknown> = {};
  c.select = () => c;
  c.is = () => c;
  c.eq = (col: string, val: unknown) => {
    eqs.push([col, val]);
    return c;
  };
  c.update = (p: Record<string, unknown>) => {
    modo = "update";
    patch = p;
    return c;
  };
  c.maybeSingle = async () => {
    if (modo === "update") h.updates.push({ tabela, patch: patch!, eqs });
    const chave = `${tabela}:${modo}`;
    if (modo === "update" && tabela === "sondagem" && patch && "status" in patch) {
      return h.resp["sondagem:status"] ?? { data: { id: "s1" }, error: null };
    }
    return h.resp[chave] ?? { data: null, error: null };
  };
  return c;
}

vi.mock("@/lib/supabase-server", () => ({
  createServerClient: async () => ({ from: (t: string) => cadeia(t) }),
}));

import { ajustarCamada } from "../queries";

const UNIDADE = "11111111-1111-4111-8111-111111111111";

function cenario(status: "rascunho" | "conferida") {
  h.resp["sondagem_camada:select"] = { data: { id: "c1", sondagem_id: "s1" }, error: null };
  h.resp["sondagem:select"] = { data: { tenant_id: "t1", projeto_id: "p1", prof_final_m: 10, status }, error: null };
  h.resp["sondagem:update"] = { data: { id: "s1" }, error: null };
  h.resp["sondagem_unidade:select"] = { data: { id: UNIDADE }, error: null };
  h.resp["sondagem_camada:update"] = { data: { id: "c1" }, error: null };
}

beforeEach(() => {
  h.resp = {};
  h.updates = [];
  h.adminUsado = false;
});

describe("ajustarCamada", () => {
  it("grava unidade e lente na camada pelo client RLS, escopada à sondagem", async () => {
    cenario("rascunho");
    const r = await ajustarCamada("c1", { unidade_id: UNIDADE, lente: true });
    expect(r).toEqual({ ok: true, sondagemId: "s1" });
    const up = h.updates.find((u) => u.tabela === "sondagem_camada");
    expect(up?.patch).toEqual({ unidade_id: UNIDADE, lente: true });
    expect(up?.eqs).toEqual([
      ["id", "c1"],
      ["sondagem_id", "s1"],
    ]);
    expect(h.adminUsado).toBe(false);
    expect(h.updates.some((u) => u.tabela === "sondagem" && "status" in u.patch)).toBe(false);
  });

  it("unidade null (não classificada) não consulta o catálogo", async () => {
    cenario("rascunho");
    h.resp["sondagem_unidade:select"] = { data: null, error: null };
    const r = await ajustarCamada("c1", { unidade_id: null, lente: false });
    expect(r.ok).toBe(true);
  });

  it("camada invisível pela RLS → sem permissão, nada gravado", async () => {
    const r = await ajustarCamada("c1", { unidade_id: null, lente: false });
    expect(r.ok).toBe(false);
    expect(r.error).toMatch(/não encontrada|sem permissão/i);
    expect(h.updates).toEqual([]);
  });

  it("membro sem update na sondagem (toque de atualizado_em volta vazio) → recusa sem gravar a camada", async () => {
    cenario("rascunho");
    h.resp["sondagem:update"] = { data: null, error: null };
    const r = await ajustarCamada("c1", { unidade_id: null, lente: false });
    expect(r.ok).toBe(false);
    expect(h.updates.some((u) => u.tabela === "sondagem_camada")).toBe(false);
  });

  it("unidade de outra concessão → mensagem da FK, sem gravar", async () => {
    cenario("rascunho");
    h.resp["sondagem_unidade:select"] = { data: null, error: null };
    const r = await ajustarCamada("c1", { unidade_id: UNIDADE, lente: false });
    expect(r).toEqual({ ok: false, error: "Unidade geotécnica não pertence a esta concessão." });
    expect(h.updates.some((u) => u.tabela === "sondagem_camada")).toBe(false);
  });

  it("se a FK composta recusar mesmo assim, traduz o erro do banco", async () => {
    cenario("rascunho");
    h.resp["sondagem_camada:update"] = {
      data: null,
      error: { code: "23503", constraint_name: "sondagem_camada_unidade_fk", message: "violates foreign key" },
    };
    const r = await ajustarCamada("c1", { unidade_id: UNIDADE, lente: false });
    expect(r).toEqual({ ok: false, error: "Unidade geotécnica não pertence a esta concessão." });
  });

  it("furo conferido volta a rascunho (antes de gravar a camada) e devolve o aviso", async () => {
    cenario("conferida");
    const r = await ajustarCamada("c1", { unidade_id: UNIDADE, lente: false });
    expect(r).toEqual({ ok: true, sondagemId: "s1", avisos: ["Sondagem voltou a rascunho: confira novamente."] });
    const iStatus = h.updates.findIndex((u) => u.tabela === "sondagem" && u.patch.status === "rascunho");
    const iCamada = h.updates.findIndex((u) => u.tabela === "sondagem_camada");
    expect(iStatus).toBeGreaterThanOrEqual(0);
    expect(iStatus).toBeLessThan(iCamada);
    expect(h.adminUsado).toBe(false);
  });

  it("falha ao voltar a rascunho não grava a camada", async () => {
    cenario("conferida");
    h.resp["sondagem:status"] = { data: null, error: { message: "boom" } };
    const r = await ajustarCamada("c1", { unidade_id: UNIDADE, lente: false });
    expect(r.ok).toBe(false);
    expect(h.updates.some((u) => u.tabela === "sondagem_camada")).toBe(false);
  });

  it("camada falha DEPOIS de o furo voltar a rascunho: o erro diz que o furo está em rascunho", async () => {
    cenario("conferida");
    h.resp["sondagem_camada:update"] = { data: null, error: { message: "boom" } };
    const r = await ajustarCamada("c1", { unidade_id: UNIDADE, lente: false });
    expect(r.ok).toBe(false);
    expect(r.error).toMatch(/rascunho/);
  });

  it("patch sem mudança (valores iguais aos gravados) não toca o furo conferido", async () => {
    cenario("conferida");
    h.resp["sondagem_camada:select"] = { data: { id: "c1", sondagem_id: "s1", unidade_id: UNIDADE, lente: false }, error: null };
    const r = await ajustarCamada("c1", { unidade_id: UNIDADE, lente: false });
    expect(r).toEqual({ ok: true, sondagemId: "s1" });
    expect(h.updates).toEqual([]);
  });
});
