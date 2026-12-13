import { describe, it, expect, vi } from "vitest";

type QueryResult = { data: unknown; error: unknown };
interface Chain extends QueryResult {
  eq: () => Chain;
  in: () => Chain;
  order: () => Chain;
  limit: () => Chain;
  maybeSingle: () => Chain;
  select: (cols?: unknown) => Chain;
}

function makeChain(result: QueryResult): Chain {
  const chain: Chain = {
    data: result.data,
    error: result.error,
    eq: () => makeChain(result),
    in: () => makeChain(result),
    order: () => makeChain(result),
    select: () => makeChain(result),
    maybeSingle: () => makeChain(result),
    limit: () => makeChain(result),
  };
  return chain;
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

import { listVersoesRestauraveis } from "../queries";

describe("listVersoesRestauraveis", () => {
  it("retorna [] em erro", async () => {
    supabaseMock = buildSupabase({
      tenant: { data: { max_versoes_restauraveis: 2 }, error: null },
      auditoria: { data: null, error: { message: "boom" } },
    });
    expect(await listVersoesRestauraveis("fresagem_registro", "f-1")).toEqual([]);
  });

  it("usa default 2 quando tenant não tem o campo configurado", async () => {
    supabaseMock = buildSupabase({
      tenant: { data: null, error: null },
      auditoria: { data: [], error: null },
    });
    expect(await listVersoesRestauraveis("fresagem_registro", "f-1")).toEqual([]);
  });

  it("resolve autor_nome em batch via app_user", async () => {
    supabaseMock = buildSupabase({
      tenant: { data: { max_versoes_restauraveis: 2 }, error: null },
      auditoria: {
        data: [
          {
            id: "a-1",
            ts: "2026-08-21T10:00:00Z",
            acao: "UPDATE",
            entidade_tipo: "fresagem_registro",
            entidade_id: "f-1",
            user_id: "user-1",
            antes: { volume_m3: 40 },
            depois: { volume_m3: 50 },
            capturado_lat: -23.5,
            capturado_lng: -46.6,
          },
        ],
        error: null,
      },
      app_user: { data: [{ id: "user-1", nome: "Maria", email: "maria@x.com" }], error: null },
    });
    const rows = await listVersoesRestauraveis("fresagem_registro", "f-1");
    expect(rows).toEqual([
      {
        id: "a-1",
        ts: "2026-08-21T10:00:00Z",
        acao: "UPDATE",
        entidade_tipo: "fresagem_registro",
        entidade_id: "f-1",
        user_id: "user-1",
        antes: { volume_m3: 40 },
        depois: { volume_m3: 50 },
        capturado_lat: -23.5,
        capturado_lng: -46.6,
        autor_nome: "Maria",
      },
    ]);
  });
});
