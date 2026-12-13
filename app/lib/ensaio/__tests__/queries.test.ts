import { describe, it, expect, vi, beforeEach } from "vitest";

type QueryResult = { data: unknown; error: unknown; count?: number | null };

function makeBuilder(result: QueryResult) {
  const calls = {
    eq: [] as unknown[][],
    order: [] as unknown[][],
    range: null as unknown[] | null,
  };
  const builder = {
    eq: (...args: unknown[]) => {
      calls.eq.push(args);
      return builder;
    },
    order: (...args: unknown[]) => {
      calls.order.push(args);
      return builder;
    },
    range: (...args: unknown[]) => {
      calls.range = args;
      return builder;
    },
    then: (resolve: (v: QueryResult) => void) => resolve(result),
  };
  return { builder, calls };
}

let lastCalls: ReturnType<typeof makeBuilder>["calls"];
let queryResult: QueryResult;
let selectOptsSeen: unknown;

const supabaseMock = {
  from: (_table: string) => ({
    select: (_cols: string, opts?: unknown) => {
      selectOptsSeen = opts;
      const { builder, calls } = makeBuilder(queryResult);
      lastCalls = calls;
      return builder;
    },
  }),
};

vi.mock("@/lib/supabase-server", () => ({
  createServerClient: async () => supabaseMock,
}));
vi.mock("@/lib/auth", () => ({ requireUser: vi.fn() }));

import { listEnsaios } from "../queries";

const OBRA_ID = "obra-1";
const ENSAIO_ROW = {
  id: "e1",
  data: "2026-08-01",
  familia: "misturas_asfalticas",
  etapa: "usinagem",
  ref_tipo: "lote",
  ref_id: "lote-1",
  ref_label: "LT-001",
  tipo: "teor_de_ligante",
  norma: "DNIT 041-ME",
  resultado: { valor: 5.2, unidade: "%" },
  parecer: "aprovado",
  responsavel: null,
  laboratorio: null,
  criado_em: "2026-08-01T00:00:00Z",
};

beforeEach(() => {
  queryResult = { data: [ENSAIO_ROW], error: null, count: 1 };
  selectOptsSeen = undefined;
});

describe("listEnsaios", () => {
  it("sem page: não chama .range() (busca tudo — lib/pendencia depende disso)", async () => {
    const result = await listEnsaios(OBRA_ID);
    expect(lastCalls.range).toBeNull();
    expect(result.total).toBe(1);
  });

  it("com page: chama .range() com from/to corretos", async () => {
    await listEnsaios(OBRA_ID, { page: 3 });
    expect(lastCalls.range).toEqual([100, 149]);
  });

  it("filtra por etapa/familia/parecer via .eq()", async () => {
    await listEnsaios(OBRA_ID, { etapa: "usinagem", familia: "ligantes", parecer: "aprovado" });
    expect(lastCalls.eq).toContainEqual(["etapa", "usinagem"]);
    expect(lastCalls.eq).toContainEqual(["familia", "ligantes"]);
    expect(lastCalls.eq).toContainEqual(["parecer", "aprovado"]);
  });

  it("sempre pede count exact", async () => {
    await listEnsaios(OBRA_ID);
    expect(selectOptsSeen).toEqual({ count: "exact" });
  });

  it("erro retorna {rows:[], total:0}, não lança", async () => {
    queryResult = { data: null, error: { message: "boom" }, count: null };
    const result = await listEnsaios(OBRA_ID, { page: 1 });
    expect(result).toEqual({ rows: [], total: 0 });
  });
});
