import { describe, it, expect, vi, beforeEach } from "vitest";

type QueryResult = { data: unknown; error: unknown; count?: number | null };
interface Chain extends QueryResult {
  eq: () => Chain;
  in: () => Chain;
  order: () => Chain;
  range: (from: number, to: number) => Chain;
  single: () => Promise<QueryResult>;
  maybeSingle: () => Promise<QueryResult>;
  select: (cols?: unknown) => Chain;
  insert: () => Chain & { select: () => Chain };
}

/** T-49: registra os `.range()` aplicados — é o que prova a paginação. */
let rangesChamados: Array<[number, number]> = [];

function makeChain(result: QueryResult): Chain {
  const chain: Chain = {
    data: result.data,
    error: result.error,
    count: result.count,
    eq: () => makeChain(result),
    in: () => makeChain(result),
    order: () => makeChain(result),
    range: (from: number, to: number) => {
      rangesChamados.push([from, to]);
      return makeChain(result);
    },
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
      const insertChain = { ...makeChain(result), select: () => makeChain(result), single: () => Promise.resolve(result) };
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

import { createTransferenciaRap, listTransferenciasRap } from "../queries";

const OBRA_ID = "obra-1";
const USER_ID = "user-1";
const TENANT_ID = "tenant-1";

const payload = {
  pilha_origem_id: "pilha-1",
  usina_destino_id: "usina-1",
  data: "2026-08-30",
  hora: "10:00",
  medida: "volume_solto" as const,
  massa_t: null,
  volume_m3: 12,
  placa_caminhao: "ABC1234",
  observacao: null,
  obra_id: OBRA_ID,
};

beforeEach(() => {
  requireUserMock.mockReset();
  requireUserMock.mockResolvedValue({ id: USER_ID });
  rangesChamados = [];
});

describe("createTransferenciaRap", () => {
  it("retorna error quando tenant não resolvível", async () => {
    supabaseMock = buildSupabase({ app_user: { data: null, error: null } });
    const result = await createTransferenciaRap(payload, null);
    expect(result.error).toBeTruthy();
  });

  it("insere com sucesso", async () => {
    supabaseMock = buildSupabase({
      app_user: { data: { tenant_id: TENANT_ID }, error: null },
      transferencia_rap: { data: { id: "transf-1" }, error: null },
    });
    const result = await createTransferenciaRap(payload, { lat: -23.5, lng: -46.6 });
    expect(result.id).toBe("transf-1");
  });

  it("retorna error quando insert falha", async () => {
    supabaseMock = buildSupabase({
      app_user: { data: { tenant_id: TENANT_ID }, error: null },
      transferencia_rap: { data: null, error: { message: "boom" } },
    });
    const result = await createTransferenciaRap(payload, null);
    expect(result.error).toBeTruthy();
  });

  it("traduz erro de RLS", async () => {
    supabaseMock = buildSupabase({
      app_user: { data: { tenant_id: TENANT_ID }, error: null },
      transferencia_rap: { data: null, error: { message: "violates row-level security policy" } },
    });
    const result = await createTransferenciaRap(payload, null);
    expect(result.error).toContain("Acesso negado");
  });
});

describe("listTransferenciasRap", () => {
  // T-49: transacional (1 linha por caminhao movido) — sem `.range()` a tela
  // carregava a obra inteira.
  it("T-49: aplica .range() da pagina pedida e devolve o count exato", async () => {
    supabaseMock = buildSupabase({ transferencia_rap: { data: [], error: null, count: 87 } });

    const out = await listTransferenciasRap(OBRA_ID, { page: 2 });

    expect(rangesChamados).toEqual([[50, 99]]);
    expect(out.total).toBe(87);
  });

  it("T-49: sem `page`, nao pagina", async () => {
    supabaseMock = buildSupabase({ transferencia_rap: { data: [], error: null } });

    await listTransferenciasRap(OBRA_ID);

    expect(rangesChamados).toEqual([]);
  });

  it("retorna [] em erro", async () => {
    supabaseMock = buildSupabase({ transferencia_rap: { data: null, error: { message: "boom" } } });
    expect(await listTransferenciasRap(OBRA_ID)).toEqual({ rows: [], total: 0 });
  });

  it("retorna [] quando não há registros", async () => {
    supabaseMock = buildSupabase({ transferencia_rap: { data: [], error: null } });
    expect(await listTransferenciasRap(OBRA_ID)).toEqual({ rows: [], total: 0 });
  });

  it("junta pilha de origem e usina de destino", async () => {
    supabaseMock = buildSupabase({
      transferencia_rap: {
        data: [
          {
            id: "t-1",
            data: "2026-08-30",
            hora: "10:00:00",
            medida: "volume_solto",
            massa_t: null,
            volume_m3: "12.000",
            cancelado_em: null,
            cancelamento_motivo: null,
            criado_por: "user-1",
            placa_caminhao: "ABC1234",
            observacao: null,
            criado_em: "2026-08-30T00:00:00Z",
            pilha_origem_id: "p-1",
            usina_destino_id: "u-1",
          },
        ],
        error: null,
      },
      estoque_pilha: { data: [{ id: "p-1", nome: "Pátio Norte" }], error: null },
      usina: { data: [{ id: "u-1", nome: "Usina Central" }], error: null },
      vw_rap_massa: { data: [{ id: "t-1", massa_t: 18, densidade_t_m3: 1.5, origem: "campo" }], error: null },
    });
    const { rows } = await listTransferenciasRap(OBRA_ID);
    expect(rows).toEqual([
      {
        id: "t-1",
        data: "2026-08-30",
        hora: "10:00:00",
        pilha_origem_nome: "Pátio Norte",
        usina_destino_nome: "Usina Central",
        medida: "volume_solto",
        quantidade: 12,
        massa: { massa_t: 18, densidade: 1.5, origem: "campo" },
        cancelado_em: null,
        cancelamento_motivo: null,
        criado_por: "user-1",
        placa_caminhao: "ABC1234",
        observacao: null,
        criado_em: "2026-08-30T00:00:00Z",
      },
    ]);
  });
});
