import { describe, it, expect, vi } from "vitest";

type QueryResult = { data: unknown; error: unknown };

function makeChain(result: QueryResult): PromiseLike<QueryResult> & Record<string, unknown> {
  const chain: Record<string, unknown> = {
    eq: () => chain,
    is: () => chain,
    select: () => chain,
    maybeSingle: () => chain,
    then: (resolve: (v: QueryResult) => void) => Promise.resolve(result).then(resolve),
  };
  return chain as PromiseLike<QueryResult> & Record<string, unknown>;
}

function buildSupabase(fromResults: Record<string, QueryResult>) {
  return {
    from: (table: string) => makeChain(fromResults[table] ?? { data: null, error: null }),
  };
}

let supabaseMock: ReturnType<typeof buildSupabase>;

vi.mock("@/lib/supabase-server", () => ({
  createServerClient: async () => supabaseMock,
}));

vi.mock("@/lib/auth", () => ({
  requireUser: async () => ({ id: "user-1" }),
}));

import { getUsinaById } from "../queries";

describe("getUsinaById", () => {
  it("retorna a usina da obra", async () => {
    supabaseMock = buildSupabase({
      usina: {
        data: {
          id: "usina-1",
          nome: "Usina Central",
          cnpj: "12345678000199",
          municipio: "São Paulo",
          uf: "SP",
          ativo: true,
        },
        error: null,
      },
    });
    expect(await getUsinaById("usina-1", "obra-1")).toEqual({
      id: "usina-1",
      nome: "Usina Central",
      cnpj: "12345678000199",
      municipio: "São Paulo",
      uf: "SP",
      ativo: true,
    });
  });

  it("retorna null quando não existe (ou é de outra obra / soft-deleted)", async () => {
    supabaseMock = buildSupabase({ usina: { data: null, error: null } });
    expect(await getUsinaById("usina-x", "obra-1")).toBeNull();
  });

  it("retorna null em erro de query (log + degrada graciosa)", async () => {
    supabaseMock = buildSupabase({ usina: { data: null, error: { message: "boom" } } });
    expect(await getUsinaById("usina-1", "obra-1")).toBeNull();
  });
});
