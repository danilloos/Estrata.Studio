import { describe, it, expect, vi, beforeEach } from "vitest";

const eqs: Array<[string, unknown]> = [];
let resultado: { data: unknown; error: unknown } = { data: [], error: null };
let atual: { data: unknown; error: unknown } = { data: null, error: null };

vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase-server", () => ({
  createServerClient: async () => ({
    from: (t: string) => {
      eqs.push(["from", t]);
      const b: Record<string, unknown> = {
        select: () => b,
        eq: (c: string, v: unknown) => (eqs.push([c, v]), b),
        or: (f: string) => (eqs.push(["or", f]), b),
        order: () => b,
        limit: () => Promise.resolve(resultado),
        maybeSingle: () => Promise.resolve(atual),
      };
      return b;
    },
  }),
}));
vi.mock("@/lib/auth", () => ({ requireUser: vi.fn() }));
vi.mock("../saida/queries", () => ({ dispararSaidaLoteAutomatica: vi.fn() }));
// T-250 fatia 3: escopo da obra (testado em escopo.test.ts).
vi.mock("../escopo", () => ({
  filtroLotesDaObra: async (_s: unknown, obraId: string) => `obra_id.eq.${obraId},and(obra_id.is.null,usina_id.in.(u-1))`,
}));

import { listLotesParaFicha } from "../detalhe/queries";

beforeEach(() => {
  eqs.length = 0;
  resultado = { data: [], error: null };
});

describe("listLotesParaFicha (T-227 S4.8)", () => {
  it("filtra pela obra e devolve id + rótulo com ticket e data", async () => {
    resultado = {
      data: [{ id: "l1", ticket: "S4-PV-001", data_usinagem: "2026-11-30" }],
      error: null,
    };
    const r = await listLotesParaFicha("obra-1");
    expect(eqs).toContainEqual(["from", "lote_usinagem"]);
    expect(eqs).toContainEqual(["or", "obra_id.eq.obra-1,and(obra_id.is.null,usina_id.in.(u-1))"]);
    expect(r).toEqual([{ id: "l1", rotulo: "S4-PV-001 (30/11/2026)" }]);
  });

  it("T-250.3: lote novo das usinas ligadas à obra aparece com o código no rótulo", async () => {
    resultado = {
      data: [{ id: "n1", ticket: "USI03-20261130-001", data_usinagem: "2026-11-30" }],
      error: null,
    };
    const r = await listLotesParaFicha("obra-1");
    expect(r).toEqual([{ id: "n1", rotulo: "USI03-20261130-001 (30/11/2026)" }]);
  });

  it("T-250.3: lote atual fora da lista é buscado com o mesmo escopo (não só obra_id)", async () => {
    resultado = { data: [], error: null };
    atual = { data: { id: "n9", ticket: "USI03-20261101-001", data_usinagem: "2026-11-01" }, error: null };
    await listLotesParaFicha("obra-1", "n9");
    expect(eqs.filter(([k]) => k === "or")).toHaveLength(2);
    expect(eqs.filter(([k]) => k === "obra_id")).toHaveLength(0);
  });

  it("S4.10: lote atual fora dos mais recentes entra nas opções (busca à parte)", async () => {
    resultado = { data: [{ id: "l1", ticket: "A", data_usinagem: "2026-11-30" }], error: null };
    atual = { data: { id: "antigo", ticket: "OLD", data_usinagem: "2025-01-02" }, error: null };
    const r = await listLotesParaFicha("obra-1", "antigo");
    expect(r.map((o) => o.id)).toEqual(["l1", "antigo"]);
    expect(r[1].rotulo).toBe("OLD (02/01/2025)");
  });

  it("S4.10: lote atual que já está na lista não é buscado nem duplicado", async () => {
    resultado = { data: [{ id: "l1", ticket: "A", data_usinagem: "2026-11-30" }], error: null };
    atual = { data: { id: "l1", ticket: "A", data_usinagem: "2026-11-30" }, error: null };
    const r = await listLotesParaFicha("obra-1", "l1");
    expect(r).toHaveLength(1);
    expect(eqs.filter(([k]) => k === "from")).toHaveLength(1);
  });

  it("S4.11: leitura do lote atual falha → opção placeholder com o id (não vira 'Sem lote')", async () => {
    resultado = { data: [], error: null };
    atual = { data: null, error: { message: "x" } };
    const r = await listLotesParaFicha("obra-1", "antigo");
    expect(r).toEqual([{ id: "antigo", rotulo: "Lote atual (não foi possível carregar)" }]);
  });

  it("erro de leitura devolve lista vazia", async () => {
    resultado = { data: null, error: { message: "x" } };
    expect(await listLotesParaFicha("obra-1")).toEqual([]);
  });
});
