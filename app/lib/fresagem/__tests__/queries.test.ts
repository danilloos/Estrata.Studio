import { describe, it, expect, vi, beforeEach } from "vitest";

type QueryResult = { data: unknown; error: unknown; count?: number | null };
interface Chain extends QueryResult {
  eq: () => Chain;
  in: () => Chain;
  order: () => Chain;
  limit: () => Chain;
  range: (from: number, to: number) => Chain;
  single: () => Promise<QueryResult>;
  maybeSingle: () => Promise<QueryResult>;
  select: (cols?: unknown) => Chain;
  insert: () => Chain & { select: () => Chain };
  update: () => Chain;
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
    limit: () => makeChain(result),
    range: (from: number, to: number) => {
      rangesChamados.push([from, to]);
      return makeChain(result);
    },
    select: () => makeChain(result),
    single: () => Promise.resolve(result),
    maybeSingle: () => Promise.resolve(result),
    insert: () => makeChain(result),
    update: () => makeChain(result),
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
vi.mock("@/lib/equipamento/queries", () => ({
  listEquipamentos: vi.fn().mockResolvedValue([]),
}));

import { createFresagem, updateFresagem, listFresagens, getFresagemById } from "../queries";

const OBRA_ID = "obra-1";
const USER_ID = "user-1";
const TENANT_ID = "tenant-1";

const trechoPayload = {
  rodovia: "BR-116",
  km_inicial: 100,
  km_final: 105,
  sentido: "crescente" as const,
  pista: "principal" as const,
  faixa: "faixa_1" as const,
  latitude: -23.5,
  longitude: -46.6,
  geom: { type: "Point" as const, coordinates: [-46.6, -23.5] as [number, number] },
  obra_id: OBRA_ID,
};

const fresagemPayload = {
  trecho_id: "",
  empreiteira_id: "emp-1",
  equipamento_id: "eq-1",
  patio_id: "pat-1",
  usina_id: null,
  data: "2026-08-21",
  hora: "14:30",
  medida: "volume_solto" as const,
  massa_t: null,
  volume_m3: 50,
  largura_m: 3.5,
  placa_caminhao: "ABC1234",
  observacao: null,
  obra_id: OBRA_ID,
};

beforeEach(() => {
  requireUserMock.mockReset();
  requireUserMock.mockResolvedValue({ id: USER_ID });
  rangesChamados = [];
});

describe("createFresagem", () => {
  it("retorna error quando tenant não resolvível", async () => {
    supabaseMock = buildSupabase({ app_user: { data: null, error: null } });
    const result = await createFresagem(OBRA_ID, trechoPayload, fresagemPayload, null);
    expect(result.error).toBeTruthy();
  });

  it("retorna error quando insert de trecho falha", async () => {
    supabaseMock = buildSupabase({
      app_user: { data: { tenant_id: TENANT_ID }, error: null },
      trecho: { data: null, error: { message: "boom" } },
    });
    const result = await createFresagem(OBRA_ID, trechoPayload, fresagemPayload, null);
    expect(result.error).toBeTruthy();
    expect(result.id).toBeUndefined();
  });

  it("insere trecho depois fresagem_registro com sucesso", async () => {
    supabaseMock = buildSupabase({
      app_user: { data: { tenant_id: TENANT_ID }, error: null },
      trecho: { data: { id: "trecho-novo" }, error: null },
      fresagem_registro: { data: { id: "fresagem-1" }, error: null },
    });
    const result = await createFresagem(OBRA_ID, trechoPayload, fresagemPayload, { lat: -23.5, lng: -46.6 });
    expect(result.id).toBe("fresagem-1");
  });

  it("retorna error quando insert de fresagem_registro falha (trecho já criado)", async () => {
    supabaseMock = buildSupabase({
      app_user: { data: { tenant_id: TENANT_ID }, error: null },
      trecho: { data: { id: "trecho-novo" }, error: null },
      fresagem_registro: { data: null, error: { message: "boom" } },
    });
    const result = await createFresagem(OBRA_ID, trechoPayload, fresagemPayload, null);
    expect(result.error).toBeTruthy();
  });
});

describe("updateFresagem", () => {
  it("atualiza com sucesso", async () => {
    supabaseMock = buildSupabase({ fresagem_registro: { data: null, error: null } });
    const result = await updateFresagem(
      "fresagem-1",
      OBRA_ID,
      { medida: "peso", quantidade: 10, largura_m: 3, placa_caminhao: "ABC1234", observacao: undefined },
      null
    );
    expect(result.ok).toBe(true);
  });

  it("propaga erro de RLS", async () => {
    supabaseMock = buildSupabase({
      fresagem_registro: { data: null, error: { message: "violates row-level security policy" } },
    });
    const result = await updateFresagem(
      "fresagem-1",
      OBRA_ID,
      { medida: "peso", quantidade: 10, largura_m: 3, placa_caminhao: "ABC1234", observacao: undefined },
      null
    );
    expect(result.ok).toBe(false);
    expect(result.error).toContain("Acesso negado");
  });
});

describe("listFresagens", () => {
  it("retorna vazio em erro", async () => {
    supabaseMock = buildSupabase({ fresagem_registro: { data: null, error: { message: "boom" } } });
    expect(await listFresagens(OBRA_ID)).toEqual({ rows: [], total: 0 });
  });

  it("retorna vazio quando não há registros", async () => {
    supabaseMock = buildSupabase({ fresagem_registro: { data: [], error: null } });
    expect(await listFresagens(OBRA_ID)).toEqual({ rows: [], total: 0 });
  });

  // T-49: `fresagem_registro` é transacional e era das listagens que mais
  // cresciam sem teto. Sem o `.range()`, a tela carregava a obra inteira.
  it("T-49: aplica .range() da página pedida", async () => {
    supabaseMock = buildSupabase({ fresagem_registro: { data: [], error: null, count: 120 } });

    const out = await listFresagens(OBRA_ID, { page: 3 });

    expect(rangesChamados).toEqual([[100, 149]]); // LISTAGEM_PAGE_SIZE=50
    expect(out.total).toBe(120); // count exato da obra, não o tamanho da página
  });

  it("T-49: sem `page`, não pagina (compatível com chamadas internas)", async () => {
    supabaseMock = buildSupabase({ fresagem_registro: { data: [], error: null } });

    await listFresagens(OBRA_ID);

    expect(rangesChamados).toEqual([]);
  });

  it("junta trecho/empreiteira/equipamento/patio", async () => {
    supabaseMock = buildSupabase({
      fresagem_registro: {
        data: [
          {
            id: "f-1",
            data: "2026-08-21",
            hora: "14:30:00",
            medida: "volume_cortado",
            massa_t: null,
            volume_m3: "50.000",
            cancelado_em: null,
            largura_m: "3.50",
            placa_caminhao: "ABC1234",
            criado_em: "2026-08-21T00:00:00Z",
            trecho_id: "t-1",
            empreiteira_id: "e-1",
            equipamento_id: "eq-1",
            patio_id: "p-1",
            usina_id: null,
          },
        ],
        error: null,
      },
      trecho: { data: [{ id: "t-1", rodovia: "BR-116", km_inicial: 100, km_final: 105 }], error: null },
      empreiteira: { data: [{ id: "e-1", nome: "Empreiteira X" }], error: null },
      equipamento: { data: [{ id: "eq-1", codigo: "EQ-001" }], error: null },
      estoque_pilha: { data: [{ id: "p-1", nome: "Pátio Norte" }], error: null },
      usina: { data: [], error: null },
      vw_rap_massa: { data: [{ id: "f-1", massa_t: "120.000", densidade_t_m3: "2.400", origem: "literatura" }], error: null },
    });
    const { rows } = await listFresagens(OBRA_ID);
    expect(rows).toEqual([
      {
        id: "f-1",
        data: "2026-08-21",
        hora: "14:30:00",
        rodovia: "BR-116",
        km_inicial: 100,
        km_final: 105,
        empreiteira_nome: "Empreiteira X",
        equipamento_codigo: "EQ-001",
        destino_nome: "Pátio Norte",
        medida: "volume_cortado",
        quantidade: 50,
        massa: { massa_t: 120, densidade: 2.4, origem: "literatura" },
        cancelado_em: null,
        largura_m: 3.5,
        placa_caminhao: "ABC1234",
        criado_em: "2026-08-21T00:00:00Z",
      },
    ]);
  });

  it("marca destino direto na usina quando patio_id é null", async () => {
    supabaseMock = buildSupabase({
      fresagem_registro: {
        data: [
          {
            id: "f-2",
            data: "2026-08-22",
            hora: "09:00:00",
            medida: "peso",
            massa_t: "20.000",
            volume_m3: null,
            cancelado_em: "2026-08-23T00:00:00Z",
            largura_m: "3.00",
            placa_caminhao: "ABC1234",
            criado_em: "2026-08-22T00:00:00Z",
            trecho_id: "t-1",
            empreiteira_id: "e-1",
            equipamento_id: "eq-1",
            patio_id: null,
            usina_id: "u-1",
          },
        ],
        error: null,
      },
      trecho: { data: [{ id: "t-1", rodovia: "BR-116", km_inicial: 100, km_final: 105 }], error: null },
      empreiteira: { data: [{ id: "e-1", nome: "Empreiteira X" }], error: null },
      equipamento: { data: [{ id: "eq-1", codigo: "EQ-001" }], error: null },
      estoque_pilha: { data: [], error: null },
      usina: { data: [{ id: "u-1", nome: "Usina Central" }], error: null },
    });
    const { rows } = await listFresagens(OBRA_ID);
    expect(rows[0].destino_nome).toBe("Usina Central (direto)");
    // Em peso a quantidade vem de `massa_t`; cancelada continua na lista, sem massa.
    expect(rows[0]).toMatchObject({ medida: "peso", quantidade: 20, massa: null, cancelado_em: "2026-08-23T00:00:00Z" });
  });
});

describe("getFresagemById", () => {
  it("retorna null quando não encontrado", async () => {
    supabaseMock = buildSupabase({ fresagem_registro: { data: null, error: null } });
    expect(await getFresagemById("f-1", OBRA_ID)).toBeNull();
  });
});
