import { describe, it, expect, vi, beforeEach } from "vitest";

type QueryResult = { data: unknown; error: unknown };
interface Chain extends QueryResult {
  eq: () => Chain;
  order: () => Chain;
  single: () => Promise<QueryResult>;
  maybeSingle: () => Promise<QueryResult>;
  insert: () => Chain & { select: () => Chain };
  select: (cols?: unknown) => Chain;
}

function makeChain(result: QueryResult): Chain {
  const chain: Chain = {
    data: result.data,
    error: result.error,
    eq: () => makeChain(result),
    order: () => makeChain(result),
    select: () => makeChain(result),
    single: () => Promise.resolve(result),
    maybeSingle: () => Promise.resolve(result),
    insert: () => makeChain(result),
  };
  return chain;
}

function buildSupabase(fromResults: Record<string, QueryResult>) {
  return {
    from: (table: string) => {
      const result = fromResults[table] ?? { data: null, error: null };
      const chain = makeChain(result);
      const insertChain = {
        ...makeChain(result),
        select: () => makeChain(result),
        single: () => Promise.resolve(result),
      };
      return { ...chain, insert: () => insertChain };
    },
  };
}

let supabaseMock: ReturnType<typeof buildSupabase>;
const requireUserMock = vi.fn();

vi.mock("@/lib/supabase-server", () => ({
  createServerClient: async () => supabaseMock,
}));
vi.mock("@/lib/auth", () => ({
  requireUser: async () => requireUserMock(),
}));

import { listEstoqueLigante, createAjusteEstoque } from "../queries";

const OBRA_ID = "obra-1";
const USINA_ID = "usina-1";
const LIGANTE_ID = "ligante-1";
const USER_ID = "user-1";
const TENANT_ID = "tenant-1";

beforeEach(() => {
  requireUserMock.mockReset();
  requireUserMock.mockResolvedValue({ id: USER_ID });
});

describe("listEstoqueLigante", () => {
  it("retorna [] em erro", async () => {
    supabaseMock = buildSupabase({
      vw_estoque_ligante_saldo: { data: null, error: { message: "boom" } },
    });
    expect(await listEstoqueLigante(OBRA_ID)).toEqual([]);
  });

  it("mapeia as rows do view, convertendo saldo_t pra number", async () => {
    supabaseMock = buildSupabase({
      vw_estoque_ligante_saldo: {
        data: [
          {
            usina_id: USINA_ID,
            usina_nome: "Usina Central",
            ligante_id: LIGANTE_ID,
            ligante_nome: "CAP 50/70",
            ligante_codigo: "COT.LIG.003",
            saldo_t: "12.500",
          },
        ],
        error: null,
      },
    });
    const rows = await listEstoqueLigante(OBRA_ID);
    expect(rows).toEqual([
      {
        usina_id: USINA_ID,
        usina_nome: "Usina Central",
        ligante_id: LIGANTE_ID,
        ligante_nome: "CAP 50/70",
        ligante_codigo: "COT.LIG.003",
        saldo_t: 12.5,
      },
    ]);
  });
});

describe("createAjusteEstoque", () => {
  it("retorna error quando tenant não resolvível", async () => {
    supabaseMock = buildSupabase({ app_user: { data: null, error: { message: "any" } } });
    const result = await createAjusteEstoque({
      obra_id: OBRA_ID,
      usina_id: USINA_ID,
      ligante_id: LIGANTE_ID,
      tanque_id: null,
      quantidade_t: 5,
      motivo: "teste",
    });
    expect(result.error).toBeTruthy();
  });

  it("insere com sucesso", async () => {
    supabaseMock = buildSupabase({
      app_user: { data: { tenant_id: TENANT_ID }, error: null },
      ligante_ajuste_estoque: { data: { id: "ajuste-1" }, error: null },
    });
    const result = await createAjusteEstoque({
      obra_id: OBRA_ID,
      usina_id: USINA_ID,
      ligante_id: LIGANTE_ID,
      tanque_id: null,
      quantidade_t: -5,
      motivo: "perda por vazamento",
    });
    expect(result.id).toBe("ajuste-1");
  });

  it("traduz erro de RLS", async () => {
    supabaseMock = buildSupabase({
      app_user: { data: { tenant_id: TENANT_ID }, error: null },
      ligante_ajuste_estoque: { data: null, error: { message: "violates row-level security policy" } },
    });
    const result = await createAjusteEstoque({
      obra_id: OBRA_ID,
      usina_id: USINA_ID,
      ligante_id: LIGANTE_ID,
      tanque_id: null,
      quantidade_t: 5,
      motivo: "teste",
    });
    expect(result.error).toContain("Acesso negado");
  });
});
