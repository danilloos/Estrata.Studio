import { describe, it, expect, vi, beforeEach } from "vitest";

type QueryResult = { data: unknown; error: unknown };
let result: QueryResult;
const calls: { table: string; eq: unknown[][]; in: unknown[][]; is: unknown[][]; order: unknown[][] } = {
  table: "",
  eq: [],
  in: [],
  is: [],
  order: [],
};

const builder = {
  eq: (...a: unknown[]) => (calls.eq.push(a), builder),
  in: (...a: unknown[]) => (calls.in.push(a), builder),
  is: (...a: unknown[]) => (calls.is.push(a), builder),
  order: (...a: unknown[]) => (calls.order.push(a), builder),
  then: (resolve: (v: QueryResult) => void) => resolve(result),
};
const supabaseMock = {
  from: (table: string) => {
    calls.table = table;
    return { select: () => builder };
  },
};

vi.mock("@/lib/supabase-server", () => ({ createServerClient: async () => supabaseMock }));
vi.mock("@/lib/auth", () => ({ requireUser: vi.fn() }));

import { listFichasMediaDoLote } from "../detalhe/queries";

const row = (o: Record<string, unknown>) => ({
  id: "f1",
  codigo_exibicao: "FE20-001",
  fe_code: "FE20",
  status: "validado",
  data_coleta: "2026-11-10",
  resultado_calc: { tl_delta_projeto: 0.12 },
  ...o,
});

beforeEach(() => {
  calls.eq = [];
  calls.in = [];
  calls.is = [];
  calls.order = [];
  result = { data: [], error: null };
});

describe("listFichasMediaDoLote", () => {
  it("filtra por lote, FE20/FE22 e status elegíveis", async () => {
    await listFichasMediaDoLote("lote-1");
    expect(calls.table).toBe("ficha_en_saio");
    expect(calls.eq).toContainEqual(["lote_usinagem_id", "lote-1"]);
    expect(calls.in).toContainEqual(["fe_code", ["FE20", "FE22"]]);
    expect(calls.in).toContainEqual(["status", ["validado", "reprovado"]]);
    expect(calls.is).toContainEqual(["excluido_em", null]);
  });

  it("separa teor (FE20) e espessura (FE22) pelo desvio de cada ficha", async () => {
    result = {
      data: [
        row({}),
        row({ id: "f2", fe_code: "FE22", codigo_exibicao: "FE22-001", resultado_calc: { espessura_desvio_pct: -3.5 } }),
        row({ id: "f3", resultado_calc: null }),
      ],
      error: null,
    };
    const r = await listFichasMediaDoLote("lote-1");
    expect(r.teor.map((f) => [f.fichaId, f.desvio])).toEqual([["f1", 0.12], ["f3", null]]);
    expect(r.espessura.map((f) => [f.fichaId, f.desvio])).toEqual([["f2", -3.5]]);
  });

  it("erro do banco: listas vazias e leituraFalhou", async () => {
    result = { data: null, error: { message: "x" } };
    expect(await listFichasMediaDoLote("lote-1")).toEqual({ teor: [], espessura: [], leituraFalhou: true });
  });

  it("leitura boa: leituraFalhou false", async () => {
    expect((await listFichasMediaDoLote("lote-1")).leituraFalhou).toBe(false);
  });

  it("ordena por data de coleta e desempata por id (determinístico)", async () => {
    await listFichasMediaDoLote("lote-1");
    expect(calls.order).toEqual([
      ["data_coleta", { ascending: false }],
      ["id", { ascending: true }],
    ]);
  });
});
