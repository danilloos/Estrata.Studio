import { describe, it, expect, vi, beforeEach } from "vitest";

type QueryResult = { data: unknown; error: unknown };

const insertCalls: { table: string; payload: unknown }[] = [];

function makeChain(
  table: string,
  result: QueryResult
): PromiseLike<QueryResult> & Record<string, unknown> {
  const chain: Record<string, unknown> = {
    eq: () => chain,
    order: () => chain,
    select: () => chain,
    insert: (payload: unknown) => {
      insertCalls.push({ table, payload });
      return chain;
    },
    single: () => chain,
    maybeSingle: () => chain,
    then: (resolve: (v: QueryResult) => void) => Promise.resolve(result).then(resolve),
  };
  return chain as PromiseLike<QueryResult> & Record<string, unknown>;
}

function buildSupabase(fromResults: Record<string, QueryResult>) {
  return {
    from: (table: string) => makeChain(table, fromResults[table] ?? { data: null, error: null }),
  };
}

let supabaseMock: ReturnType<typeof buildSupabase>;

vi.mock("@/lib/supabase-server", () => ({
  createServerClient: async () => supabaseMock,
}));

const requireUserMock = vi.fn();
vi.mock("@/lib/auth", () => ({
  requireUser: () => requireUserMock(),
}));

import { listEstoqueRap, createAjusteRap } from "../queries";

const OBRA_ID = "obra-1";

describe("listEstoqueRap", () => {
  it("retorna [] em erro", async () => {
    supabaseMock = buildSupabase({
      vw_estoque_rap_saldo: { data: null, error: { message: "boom" } },
    });
    expect(await listEstoqueRap(OBRA_ID)).toEqual([]);
  });

  it("mapeia as rows do view, convertendo saldo_t pra number", async () => {
    supabaseMock = buildSupabase({
      vw_estoque_rap_saldo: {
        data: [
          { usina_id: "usina-1", usina_nome: "Usina Central", saldo_t: "18.500", estimado: true },
          { usina_id: "usina-2", usina_nome: "Usina Sul", saldo_t: 30, estimado: false },
        ],
        error: null,
      },
    });
    const rows = await listEstoqueRap(OBRA_ID);
    expect(rows).toEqual([
      { usina_id: "usina-1", usina_nome: "Usina Central", saldo_t: 18.5, estimado: true },
      { usina_id: "usina-2", usina_nome: "Usina Sul", saldo_t: 30, estimado: false },
    ]);
  });
});

describe("createAjusteRap", () => {
  beforeEach(() => {
    insertCalls.length = 0;
    requireUserMock.mockResolvedValue({ id: "user-1" });
  });

  it("insere com tenant_id + criado_por e retorna o id", async () => {
    supabaseMock = buildSupabase({
      app_user: { data: { tenant_id: "tenant-1" }, error: null },
      rap_ajuste_estoque: { data: { id: "rae-1" }, error: null },
    });
    const result = await createAjusteRap({
      obra_id: OBRA_ID,
      usina_id: "usina-1",
      quantidade_t: -18.5,
      motivo: "Inventário",
    });
    expect(result).toEqual({ id: "rae-1" });
    expect(insertCalls).toContainEqual({
      table: "rap_ajuste_estoque",
      payload: {
        tenant_id: "tenant-1",
        obra_id: OBRA_ID,
        usina_id: "usina-1",
        quantidade_t: -18.5,
        motivo: "Inventário",
        criado_por: "user-1",
      },
    });
  });

  it("sem tenant resolvido → erro de sessão, sem insert", async () => {
    supabaseMock = buildSupabase({
      app_user: { data: null, error: null },
    });
    const result = await createAjusteRap({
      obra_id: OBRA_ID,
      usina_id: "usina-1",
      quantidade_t: 5,
      motivo: "x",
    });
    expect(result.id).toBeUndefined();
    expect(result.error).toContain("sessão");
    expect(insertCalls).toHaveLength(0);
  });

  it("traduz violação de RLS pra mensagem de permissão", async () => {
    supabaseMock = buildSupabase({
      app_user: { data: { tenant_id: "tenant-1" }, error: null },
      rap_ajuste_estoque: {
        data: null,
        error: {
          message: 'new row violates row-level security policy for table "rap_ajuste_estoque"',
        },
      },
    });
    const result = await createAjusteRap({
      obra_id: OBRA_ID,
      usina_id: "usina-1",
      quantidade_t: 5,
      motivo: "x",
    });
    expect(result.error).toBe(
      "Acesso negado — só admin do tenant ou gestor de obra podem lançar ajuste de estoque."
    );
  });

  it("erro genérico → mensagem amigável", async () => {
    supabaseMock = buildSupabase({
      app_user: { data: { tenant_id: "tenant-1" }, error: null },
      rap_ajuste_estoque: { data: null, error: { message: "boom" } },
    });
    const result = await createAjusteRap({
      obra_id: OBRA_ID,
      usina_id: "usina-1",
      quantidade_t: 5,
      motivo: "x",
    });
    expect(result.error).toBe(
      "Falha ao salvar o ajuste. Tente novamente; se persistir, contate o suporte."
    );
  });
});
