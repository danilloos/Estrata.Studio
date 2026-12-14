import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * D-02: o filtro do mês usava `${mes}-31` como limite; em mês de 30 dias (e fevereiro) o banco
 * rejeita a data e a lista vinha vazia. O limite correto é `< primeiro dia do mês seguinte`.
 */
const h = vi.hoisted(() => ({ chamadas: [] as { m: string; args: unknown[] }[] }));

vi.mock("@/lib/logger", () => ({ logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn() } }));
vi.mock("@/lib/supabase-server", () => ({
  createServerClient: async () => ({
    from: () => {
      const q: Record<string, unknown> = {};
      for (const m of ["select", "eq", "neq", "gte", "lt", "lte", "is", "order"]) {
        q[m] = (...args: unknown[]) => {
          h.chamadas.push({ m, args });
          return q;
        };
      }
      q.then = (ok: (v: unknown) => unknown) => Promise.resolve({ data: [], error: null }).then(ok);
      return q;
    },
  }),
}));

import { listPeriodosParaAplicacao } from "../aplicacao/queries";

beforeEach(() => {
  h.chamadas = [];
});

describe("listPeriodosParaAplicacao: limites do mês", () => {
  it.each([
    ["2026-02-10", "2026-02-01", "2026-03-01"],
    ["2026-04-30", "2026-04-01", "2026-05-01"],
    ["2026-06-15", "2026-06-01", "2026-07-01"],
    ["2026-09-30", "2026-09-01", "2026-10-01"],
    ["2026-11-30", "2026-11-01", "2026-12-01"],
    ["2026-12-31", "2026-12-01", "2027-01-01"],
    ["2026-07-31", "2026-07-01", "2026-08-01"],
  ])("data %s filtra [%s, %s)", async (data, ini, fim) => {
    await listPeriodosParaAplicacao("obra-1", data);
    const col = (m: string) => h.chamadas.filter((c) => c.m === m && c.args[0] === "mes_referencia");
    expect(col("gte").map((c) => c.args[1])).toEqual([ini]);
    expect(col("lt").map((c) => c.args[1])).toEqual([fim]);
    expect(col("lte")).toEqual([]);
  });
});
