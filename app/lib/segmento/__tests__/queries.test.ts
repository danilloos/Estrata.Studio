import { describe, it, expect, vi, beforeEach } from "vitest";

// Builder recursivo — mesmo padrão de lib/trecho/__tests__/queries.test.ts.
type QueryResult = { data: unknown; error: unknown };
interface Chain extends QueryResult {
  select: (cols?: unknown) => Chain;
  eq: () => Chain;
  is: () => Chain;
  order: () => Chain;
}

function makeChain(result: QueryResult): Chain {
  const chain: Chain = {
    data: result.data,
    error: result.error,
    select: () => makeChain(result),
    eq: () => makeChain(result),
    is: () => makeChain(result),
    order: () => makeChain(result),
  };
  return chain;
}

let queryResult: QueryResult = { data: [], error: null };

vi.mock("@/lib/supabase-server", () => ({
  createServerClient: async () => ({
    from: () => makeChain(queryResult),
  }),
}));

vi.mock("@/lib/logger", () => ({
  logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn() },
}));

import { listSegmentosByObra } from "../queries";

const OBRA_ID = "44444444-4444-4444-4444-444444444444";
const TRECHO_ID = "55555555-5555-5555-5555-555555555555";

const ROW = {
  id: "66666666-6666-6666-6666-666666666666",
  trecho_id: TRECHO_ID,
  ordem: 1,
  km_ref_inicial: "408+500",
  km_num_inicial: "408.5",
  km_ref_final: "409+000",
  km_num_final: "409",
  tipo_pista: "dupla",
  previsao_duplicacao: true,
  marginal_sul_existe: false,
  marginal_norte_existe: true,
  previsao_marginal_sul: false,
  previsao_marginal_norte: false,
  criado_em: "2026-08-25T12:00:00.000Z",
};

describe("listSegmentosByObra", () => {
  beforeEach(() => {
    queryResult = { data: [], error: null };
  });

  it("retorna [] quando a query falha", async () => {
    queryResult = { data: null, error: { message: "boom" } };
    const rows = await listSegmentosByObra(OBRA_ID);
    expect(rows).toEqual([]);
  });

  it("normaliza a row (strings numéricas → number, tipo_pista válido)", async () => {
    queryResult = { data: [ROW], error: null };
    const rows = await listSegmentosByObra(OBRA_ID);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      id: ROW.id,
      trecho_id: TRECHO_ID,
      ordem: 1,
      km_num_inicial: 408.5,
      km_num_final: 409,
      tipo_pista: "dupla",
      previsao_duplicacao: true,
      marginal_norte_existe: true,
    });
  });

  it("descarta rows com tipo_pista fora do enum (defense in depth)", async () => {
    queryResult = { data: [{ ...ROW, tipo_pista: "tripla" }], error: null };
    const rows = await listSegmentosByObra(OBRA_ID);
    expect(rows).toEqual([]);
  });

  it("aceita km_num null (regex não casou o texto livre)", async () => {
    queryResult = { data: [{ ...ROW, km_num_inicial: null, km_num_final: null }], error: null };
    const rows = await listSegmentosByObra(OBRA_ID);
    expect(rows[0].km_num_inicial).toBeNull();
    expect(rows[0].km_num_final).toBeNull();
  });
});
