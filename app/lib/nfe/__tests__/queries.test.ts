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

import { listNfes } from "../queries";

const OBRA_ID = "obra-1";
const NFE_ROW = {
  id: "nf1",
  numero: "NF-001",
  data_nf: "2026-08-01",
  quantidade_t: 10,
  status: "valido",
  fornecedor_id: null,
  fornecedor: null,
  ligante_id: "l1",
  ligante: { nome: "CAP 50/70", codigo: "COT.LIG.001" },
  local_entrega_id: null,
  local_entrega: null,
  ensaios: null,
  observacao: null,
  criado_em: "2026-08-01T00:00:00Z",
};

beforeEach(() => {
  queryResult = { data: [NFE_ROW], error: null, count: 1 };
  selectOptsSeen = undefined;
});

describe("listNfes", () => {
  it("sem page: não chama .range() (busca tudo — lib/pendencia depende disso)", async () => {
    const result = await listNfes(OBRA_ID);
    expect(lastCalls.range).toBeNull();
    expect(result.total).toBe(1);
  });

  it("com page: chama .range() com from/to corretos", async () => {
    await listNfes(OBRA_ID, { page: 1 });
    expect(lastCalls.range).toEqual([0, 49]);
  });

  it("status filtra via .eq('status', ...)", async () => {
    await listNfes(OBRA_ID, { status: "pendente" });
    expect(lastCalls.eq).toContainEqual(["status", "pendente"]);
  });

  it("sempre pede count exact", async () => {
    await listNfes(OBRA_ID);
    expect(selectOptsSeen).toEqual({ count: "exact" });
  });

  it("erro retorna {rows:[], total:0}, não lança", async () => {
    queryResult = { data: null, error: { message: "boom" }, count: null };
    const result = await listNfes(OBRA_ID, { page: 1 });
    expect(result).toEqual({ rows: [], total: 0 });
  });
});
