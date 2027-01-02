import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * Migration 0271: `valor_acumulado` some do SELECT de quem não é admin/gestor. A tabela nunca é lida com a coluna nem com `*`;
 * o valor vem de `vw_periodo_valor`, só quando a tela já sabe que a pessoa pode ver.
 */
const h = vi.hoisted(() => ({
  selects: [] as { tabela: string; cols: string }[],
  view: { data: [] as unknown[], error: null as null | { message: string } },
}));

const PERIODO = {
  id: "p1",
  mes_referencia: "2027-01-01",
  numero: 1,
  status: "fechado",
  aberto_em: "2027-01-01T00:00:00Z",
  fechado_em: "2027-01-31T00:00:00Z",
  empreiteira_id: "e1",
  criado_em: "2027-01-01T00:00:00Z",
  atualizado_em: "2027-01-31T00:00:00Z",
  empreiteira: { id: "e1", nome: "TESTE Empreiteira" },
};

function chain(resolve: () => unknown, um?: unknown) {
  const c: Record<string, unknown> = {};
  for (const m of ["eq", "is", "in", "order"]) c[m] = () => c;
  c.maybeSingle = () => Promise.resolve({ data: um, error: null });
  c.then = (res: (v: unknown) => unknown) => res(resolve());
  return c;
}

vi.mock("@/lib/supabase-server", () => ({
  createServerClient: async () => ({
    from: (tabela: string) => ({
      select: (cols: string) => {
        h.selects.push({ tabela, cols });
        if (tabela === "vw_periodo_valor") return chain(() => h.view);
        if (tabela === "periodo_medicao") return chain(() => ({ data: [PERIODO], error: null }), PERIODO);
        return chain(() => ({ data: [], error: null, count: 0 }));
      },
    }),
  }),
}));
vi.mock("@/lib/auth", () => ({ requireUser: vi.fn() }));
vi.mock("@/lib/tenant", () => ({ resolveTenantId: vi.fn() }));
vi.mock("server-only", () => ({}));

import { getPeriodoMedicao, listPeriodosMedicao } from "../queries";

beforeEach(() => {
  h.selects.length = 0;
  h.view.data = [];
  h.view.error = null;
});

function colunasDoPeriodo() {
  return h.selects.filter((s) => s.tabela === "periodo_medicao").map((s) => s.cols);
}

describe("listagem de períodos sem valor acumulado para operador", () => {
  it("lista: não pede valor_acumulado nem * à tabela e devolve null", async () => {
    const rows = await listPeriodosMedicao("o1");
    for (const c of colunasDoPeriodo()) {
      expect(c).not.toMatch(/valor_acumulado/);
      expect(c).not.toMatch(/\*/);
    }
    expect(h.selects.some((s) => s.tabela === "vw_periodo_valor")).toBe(false);
    expect(rows[0].valor_acumulado).toBeNull();
  });

  it("detalhe: não pede valor_acumulado nem * à tabela e devolve null", async () => {
    const p = await getPeriodoMedicao("p1", "o1");
    for (const c of colunasDoPeriodo()) {
      expect(c).not.toMatch(/valor_acumulado/);
      expect(c).not.toMatch(/\*/);
    }
    expect(h.selects.some((s) => s.tabela === "vw_periodo_valor")).toBe(false);
    expect(p?.valor_acumulado).toBeNull();
  });
});

describe("quem pode ver valor", () => {
  it("lista: junta valor_acumulado da view por id", async () => {
    h.view.data = [{ id: "p1", obra_id: "o1", valor_acumulado: 777.25 }];
    const rows = await listPeriodosMedicao("o1", true);
    expect(h.selects.some((s) => s.tabela === "vw_periodo_valor")).toBe(true);
    expect(rows[0].valor_acumulado).toBe(777.25);
    for (const c of colunasDoPeriodo()) expect(c).not.toMatch(/valor_acumulado/);
  });

  it("detalhe: junta valor_acumulado da view; erro na view deixa null", async () => {
    h.view.data = [{ id: "p1", obra_id: "o1", valor_acumulado: 10 }];
    expect((await getPeriodoMedicao("p1", "o1", true))?.valor_acumulado).toBe(10);
    h.view.error = { message: "falha" };
    expect((await getPeriodoMedicao("p1", "o1", true))?.valor_acumulado).toBeNull();
  });
});
