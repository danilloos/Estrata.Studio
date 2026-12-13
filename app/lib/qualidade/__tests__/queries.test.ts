import { describe, it, expect, vi, beforeEach } from "vitest";

type Resp = { count?: number | null; data?: unknown; error?: unknown };

const h = vi.hoisted(() => ({ fila: [] as Array<{ count?: number | null; data?: unknown; error?: unknown }> }));

vi.mock("@/lib/logger", () => ({ logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn() } }));
vi.mock("@/lib/cep/series", () => ({ getCepKpi: async () => [] }));
vi.mock("@/lib/supabase-server", () => ({
  createServerClient: async () => ({
    // Cada from() consome a próxima resposta, na ordem do Promise.all:
    // validados, reprovados, pendências, FP médio.
    from: () => {
      const resp = h.fila.shift() ?? {};
      const q: Record<string, unknown> = {};
      for (const m of ["select", "eq", "is", "gte", "lte", "in"]) q[m] = () => q;
      q.maybeSingle = async () => ({ data: null, error: null, ...resp });
      q.then = (ok: (v: unknown) => unknown) => Promise.resolve({ data: null, error: null, ...resp }).then(ok);
      return q;
    },
  }),
}));

import { getKpiDashboard } from "../queries";

function fila(validados: number, reprovados: number, pend: string[], fp: Resp["data"] = null) {
  h.fila = [
    { count: validados },
    { count: reprovados },
    { data: pend.map((status) => ({ status })) },
    { data: fp },
  ];
}

beforeEach(() => {
  h.fila = [];
});

describe("getKpiDashboard", () => {
  it("calcula ensaios do mês, taxa NC e pendências por status", async () => {
    fila(9, 1, ["rascunho", "rascunho", "em_coleta", "em_ensaio"]);
    const r = await getKpiDashboard("obra-1", { ano: 2026, mes: 3 });
    expect(r.anoMes).toBe("2026-03");
    expect(r.cards.ensaiosNoMes).toEqual({ valor: 9, total: 10 });
    expect(r.cards.taxaNc).toEqual({ percentual: 10, reprovados: 1, validados: 9 });
    expect(r.cards.pendencias).toEqual({ total: 4, rascunho: 2, emColeta: 1, emEnsaio: 1 });
  });

  it("taxa NC arredonda a 1 casa", async () => {
    fila(2, 1, []);
    const r = await getKpiDashboard("obra-1", { ano: 2026, mes: 11 });
    expect(r.cards.taxaNc.percentual).toBe(33.3);
  });

  it("sem amostras a taxa NC é null (sem divisão por zero)", async () => {
    fila(0, 0, []);
    const r = await getKpiDashboard("obra-1", { ano: 2026, mes: 1 });
    expect(r.cards.taxaNc.percentual).toBeNull();
    expect(r.cards.ensaiosNoMes.total).toBe(0);
  });

  it("FP médio vem da view; sem linha fica pendente", async () => {
    fila(1, 0, [], { fp_medio: 1.025, lotos_no_periodo: 3 });
    const com = await getKpiDashboard("obra-1", { ano: 2026, mes: 2 });
    expect(com.cards.fpMedio).toEqual({ valor: 1.025, pendente: false });

    fila(1, 0, [], null);
    const sem = await getKpiDashboard("obra-1", { ano: 2026, mes: 2 });
    expect(sem.cards.fpMedio).toEqual({ valor: null, pendente: true });
  });
});
