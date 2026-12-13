import { describe, it, expect, vi } from "vitest";

type QueryResult = { data: unknown; error: unknown };
interface Chain extends QueryResult {
  order: () => Chain;
  select: (cols?: unknown) => Chain;
}

function makeChain(result: QueryResult): Chain {
  return {
    data: result.data,
    error: result.error,
    order: () => makeChain(result),
    select: () => makeChain(result),
  };
}

let supabaseMock: { from: (table: string) => Chain };

vi.mock("@/lib/supabase-server", () => ({
  createServerClient: async () => supabaseMock,
}));

import { listPlanoControleEfetivo } from "../queries";
import type { PlanoControleRow } from "../schema";

function buildRow(overrides: Partial<PlanoControleRow> = {}): PlanoControleRow {
  return {
    id: "pct-1",
    obra_id: null,
    fe_code: "FE17",
    quantidade_fixa: null,
    frequencia_valor: 100,
    frequencia_unidade: "t",
    contrato_ref: null,
    ...overrides,
  };
}

describe("listPlanoControleEfetivo", () => {
  it("retorna [] quando não há regras", async () => {
    supabaseMock = { from: () => makeChain({ data: [], error: null }) };
    expect(await listPlanoControleEfetivo("obra-1")).toEqual([]);
  });

  it("retorna o default do tenant quando não há override da obra", async () => {
    const rows = [buildRow({ fe_code: "FE17", obra_id: null })];
    supabaseMock = { from: () => makeChain({ data: rows, error: null }) };
    const result = await listPlanoControleEfetivo("obra-1");
    expect(result).toEqual(rows);
  });

  it("override da obra vence sobre o default do tenant, para o mesmo fe_code", async () => {
    const rows = [
      buildRow({ id: "default", fe_code: "FE17", obra_id: null, frequencia_valor: 100 }),
      buildRow({ id: "override", fe_code: "FE17", obra_id: "obra-1", frequencia_valor: 50 }),
    ];
    supabaseMock = { from: () => makeChain({ data: rows, error: null }) };
    const result = await listPlanoControleEfetivo("obra-1");
    expect(result).toHaveLength(1);
    expect(result[0].id).toBe("override");
    expect(result[0].frequencia_valor).toBe(50);
  });

  it("override de OUTRA obra não afeta a obra corrente (mantém o default)", async () => {
    const rows = [
      buildRow({ id: "default", fe_code: "FE17", obra_id: null }),
      buildRow({ id: "override-outra-obra", fe_code: "FE17", obra_id: "obra-2" }),
    ];
    supabaseMock = { from: () => makeChain({ data: rows, error: null }) };
    const result = await listPlanoControleEfetivo("obra-1");
    expect(result).toHaveLength(1);
    expect(result[0].id).toBe("default");
  });

  it("mescla regras de fe_codes diferentes (default de um, override de outro)", async () => {
    const rows = [
      buildRow({ id: "default-fe17", fe_code: "FE17", obra_id: null }),
      buildRow({ id: "override-fe02", fe_code: "FE02", obra_id: "obra-1" }),
    ];
    supabaseMock = { from: () => makeChain({ data: rows, error: null }) };
    const result = await listPlanoControleEfetivo("obra-1");
    expect(result.map((r) => r.id).sort()).toEqual(["default-fe17", "override-fe02"]);
  });
});
