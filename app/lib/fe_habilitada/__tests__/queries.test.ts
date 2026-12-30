import { describe, it, expect, vi, beforeEach } from "vitest";

type QueryResult = { data: unknown; error: unknown };

function makeChain(result: QueryResult) {
  const chain: Record<string, unknown> = {
    data: result.data,
    error: result.error,
    eq: () => chain,
    is: () => chain,
    order: () => chain,
    select: () => chain,
    maybeSingle: () => Promise.resolve(result),
    single: () => Promise.resolve(result),
    update: () => chain,
    delete: () => Promise.resolve(result),
  };
  return chain as never;
}

function buildSupabase(fromResults: Record<string, QueryResult>) {
  return {
    from: (table: string) => {
      const result = fromResults[table] ?? { data: null, error: null };
      const chain = makeChain(result) as Record<string, unknown>;
      const insertChain = {
        ...(makeChain(result) as Record<string, unknown>),
        select: () => makeChain(result),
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
  ehSoLaboratorio: async () => false,
}));
vi.mock("@/lib/domain/ficha_catalogo", () => ({
  listFeCodes: () => ["FE07", "FE17", "FE20"],
}));

import { listFeCodesHabilitadas, listFeCodesHabilitadasPorObra, salvarFeHabilitada } from "../queries";

const TENANT_ID = "tenant-1";
const USER_ID = "user-1";
const OBRA_1 = "00000000-0000-0000-0000-00000000a100";
const OBRA_2 = "00000000-0000-0000-0000-00000000a200";

beforeEach(() => {
  requireUserMock.mockReset();
  requireUserMock.mockResolvedValue({ id: USER_ID });
});

describe("listFeCodesHabilitadasPorObra — mesma regra, uma leitura, várias obras", () => {
  it("cada obra recebe o resultado da cascata dela", async () => {
    supabaseMock = buildSupabase({
      fe_habilitada: {
        data: [
          { fe_code: "FE07", obra_id: null, habilitada: false },
          { fe_code: "FE07", obra_id: OBRA_2, habilitada: true },
          { fe_code: "FE17", obra_id: OBRA_1, habilitada: false },
        ],
        error: null,
      },
    });
    const porObra = await listFeCodesHabilitadasPorObra([OBRA_1, OBRA_2]);
    expect(porObra[OBRA_1]).toEqual(await listFeCodesHabilitadas(OBRA_1));
    expect(porObra[OBRA_2]).toEqual(await listFeCodesHabilitadas(OBRA_2));
    expect(porObra[OBRA_1]).toEqual(["FE20"]);
    expect(porObra[OBRA_2]).toEqual(["FE07", "FE17", "FE20"]);
  });

  it("sem obra: objeto vazio", async () => {
    supabaseMock = buildSupabase({ fe_habilitada: { data: [], error: null } });
    expect(await listFeCodesHabilitadasPorObra([])).toEqual({});
  });
});

describe("listFeCodesHabilitadas — cascata sobre o universo de listFeCodes()", () => {
  it("sem nenhuma linha configurada → todas habilitadas", async () => {
    supabaseMock = buildSupabase({ fe_habilitada: { data: [], error: null } });
    expect(await listFeCodesHabilitadas(OBRA_1)).toEqual(["FE07", "FE17", "FE20"]);
  });

  it("default do tenant desliga uma FE pra todas as obras sem override", async () => {
    supabaseMock = buildSupabase({
      fe_habilitada: {
        data: [{ fe_code: "FE07", obra_id: null, habilitada: false }],
        error: null,
      },
    });
    expect(await listFeCodesHabilitadas(OBRA_1)).toEqual(["FE17", "FE20"]);
  });

  it("override da obra religa o que o tenant desligou", async () => {
    supabaseMock = buildSupabase({
      fe_habilitada: {
        data: [
          { fe_code: "FE07", obra_id: null, habilitada: false },
          { fe_code: "FE07", obra_id: OBRA_1, habilitada: true },
        ],
        error: null,
      },
    });
    expect(await listFeCodesHabilitadas(OBRA_1)).toEqual(["FE07", "FE17", "FE20"]);
  });
});

describe("salvarFeHabilitada — select-then-branch", () => {
  it("rejeita fe_code inválido sem tocar o banco", async () => {
    supabaseMock = buildSupabase({});
    const r = await salvarFeHabilitada({ obraId: null, feCode: "FE1", habilitada: false });
    expect(r.ok).toBe(false);
  });

  // Nota: o mock de chain (mesmo padrão de limite_aceite/__tests__) não
  // diferencia o resultado do select de existência do resultado do
  // insert/update — os 2 testes abaixo cobrem os 2 escopos (default do
  // tenant / override de obra) chegando ao fim com sucesso, não qual
  // branch (insert vs update) rodou por dentro.
  it("salva no escopo default do tenant (obraId null)", async () => {
    supabaseMock = buildSupabase({
      app_user: { data: { tenant_id: TENANT_ID }, error: null },
      fe_habilitada: { data: { id: "feh-1" }, error: null },
    });
    const r = await salvarFeHabilitada({ obraId: null, feCode: "FE20", habilitada: false });
    expect(r).toEqual({ ok: true, id: "feh-1" });
  });

  it("salva no escopo de override de obra", async () => {
    supabaseMock = buildSupabase({
      app_user: { data: { tenant_id: TENANT_ID }, error: null },
      fe_habilitada: { data: { id: "feh-2" }, error: null },
    });
    const r = await salvarFeHabilitada({ obraId: OBRA_1, feCode: "FE20", habilitada: true });
    expect(r).toEqual({ ok: true, id: "feh-2" });
  });
});
