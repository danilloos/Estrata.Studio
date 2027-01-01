import { describe, it, expect, vi, beforeEach } from "vitest";
import {
  listPilhas,
  getPilha,
  createPilha,
  deriveStatus,
  listLevantamentosByPilha,
  listLotesByPilha,
  getDisponibilidadeRap,
  listPilhasForLoteSelect,
  listPilhasForSelect,
  listPilhasEstradaForSelect,
  listPilhaFotos,
  attachPilhaFoto,
} from "../queries";

// --- Mocks ----------------------------------------------------------------

const rpc = vi.fn();
const requireUserMock = vi.fn();

vi.mock("@/lib/auth", () => ({
  requireUser: async () => requireUserMock(),
}));

/**
 * Builder thenable recursivo — cada método retorna o próprio builder, e o
 * `await` resolve para o `result` configurado. Suporta chain de qualquer
 * profundidade: `.select().eq().eq().order().limit(1).then()` ou
 * `.select().in().order()`.
 *
 * Padrão copiado de `lib/__tests__/auth.test.ts:29`.
 */
type QueryResult = { data: unknown; error: unknown };
function makeChain(result: QueryResult): QueryResult & {
  eq: () => ReturnType<typeof makeChain>;
  or: () => ReturnType<typeof makeChain>;
  in: () => ReturnType<typeof makeChain>;
  is: () => ReturnType<typeof makeChain>;
  order: () => ReturnType<typeof makeChain>;
  limit: () => ReturnType<typeof makeChain>;
  maybeSingle: () => ReturnType<typeof makeChain>;
  then: <R>(onFulfilled: (v: QueryResult) => R | PromiseLike<R>) => Promise<R>;
} {
  return {
    data: result.data,
    error: result.error,
    eq: () => makeChain(result),
    or: () => makeChain(result),
    in: () => makeChain(result),
    is: () => makeChain(result),
    order: () => makeChain(result),
    limit: () => makeChain(result),
    maybeSingle: () => makeChain(result),
    then: (onFulfilled) => Promise.resolve(result).then(onFulfilled),
  };
}

/**
 * Constrói supabase fake onde cada tabela tem seu próprio `{ data, error }`.
 * `from(table)` retorna o builder para aquela tabela.
 */
function buildSupabase(fromResults: Record<string, QueryResult>) {
  return {
    rpc,
    from: (table: string) => ({
      select: () => makeChain(fromResults[table] ?? { data: null, error: null }),
    }),
  };
}

vi.mock("@/lib/supabase-server", () => ({
  createServerClient: async () => supabaseMock,
}));
// T-250 fatia 4a: lotes pelo escopo da obra (filtroLotesDaObra), testado em lib/lote.
vi.mock("@/lib/lote/escopo", () => ({ filtroLotesDaObra: async () => "obra_id.eq.x" }));

let supabaseMock: ReturnType<typeof buildSupabase>;

// --- Fixtures -------------------------------------------------------------

const OBRA_ID = "00000000-0000-0000-0000-000000000001";
const PILHA_ID_A = "p0000000-0000-0000-0000-00000000000a";
const PILHA_ID_B = "p0000000-0000-0000-0000-00000000000b";

const pilhaRowsFixture = [
  {
    id: PILHA_ID_A,
    nome: "Pilha Norte",
    usina_id: null,
    rodovia: "BR-116",
    km: "KM 100",
    municipio: "Curitiba",
    latitude: -25.4,
    longitude: -49.3,
    atualizado_em: "2026-07-15T10:00:00Z",
    contaminacao: "limpo",
  },
  {
    id: PILHA_ID_B,
    nome: "Pilha Sul",
    usina_id: null,
    rodovia: null,
    km: null,
    municipio: null,
    latitude: null,
    longitude: null,
    atualizado_em: "2026-07-10T10:00:00Z",
    contaminacao: "organica",
  },
];

beforeEach(() => {
  rpc.mockReset();
  supabaseMock = buildSupabase({});
  requireUserMock.mockReset();
  requireUserMock.mockResolvedValue({ id: "user-1" });
});

// --- listPilhas -----------------------------------------------------------

describe("listPilhas", () => {
  it("retorna [] quando supabase retorna erro de leitura", async () => {
    supabaseMock = buildSupabase({
      estoque_pilha: { data: [], error: { message: "RLS denied" } },
    });
    const result = await listPilhas(OBRA_ID);
    expect(result).toEqual([]);
  });

  it("retorna [] quando não há pilhas", async () => {
    supabaseMock = buildSupabase({
      estoque_pilha: { data: [], error: null },
    });
    const result = await listPilhas(OBRA_ID);
    expect(result).toEqual([]);
  });

  it("join client-side com levantamento — massa da visão e status", async () => {
    // T-113: a view já devolve 1 linha por pilha (DISTINCT ON server-side) —
    // o fixture não precisa mais simular múltiplos registros por pilha.
    supabaseMock = buildSupabase({
      estoque_pilha: { data: pilhaRowsFixture, error: null },
      vw_pilha_ultimo_levantamento: {
        data: [
          {
            pilha_id: PILHA_ID_A,
            volume_m3: 100,
            densidade: 1.5,
            massa_t: 150,
            densidade_usada: 1.5,
            densidade_origem: "levantamento",
            contaminacao: "limpo",
          },
          {
            pilha_id: PILHA_ID_B,
            volume_m3: 50,
            densidade: null,
            massa_t: 60,
            densidade_usada: 1.2,
            densidade_origem: "campo",
            contaminacao: "organica",
          },
        ],
        error: null,
      },
    });
    const result = await listPilhas(OBRA_ID);
    expect(result).toHaveLength(2);

    const pilhaA = result.find((p) => p.id === PILHA_ID_A)!;
    expect(pilhaA.volume_m3).toBe(100);
    expect(pilhaA.massa_t).toBe(150); // 100 * 1.5
    expect(pilhaA.status).toBe("disponivel");
    expect(pilhaA.contaminacao).toBe("limpo");

    const pilhaB = result.find((p) => p.id === PILHA_ID_B)!;
    expect(pilhaB.volume_m3).toBe(50);
    expect(pilhaB.massa_t).toBe(60);
    expect(pilhaB.status).toBe("atencao"); // organica
  });

  it("mantém pilha sem levantamento como 'disponivel'", async () => {
    supabaseMock = buildSupabase({
      estoque_pilha: { data: pilhaRowsFixture, error: null },
      vw_pilha_ultimo_levantamento: { data: [], error: null },
    });
    const result = await listPilhas(OBRA_ID);
    const pilhaA = result.find((p) => p.id === PILHA_ID_A)!;
    expect(pilhaA.volume_m3).toBeNull();
    expect(pilhaA.massa_t).toBeNull();
    // T-106: status não depende mais do levantamento — vem do cadastro.
    expect(pilhaA.status).toBe("disponivel");
    expect(pilhaA.contaminacao).toBe("limpo");
  });

  it("T-106: pilha sem contaminação informada fica 'disponivel'", async () => {
    supabaseMock = buildSupabase({
      estoque_pilha: {
        data: [{ ...pilhaRowsFixture[0], contaminacao: null }],
        error: null,
      },
      vw_pilha_ultimo_levantamento: { data: [], error: null },
    });
    const result = await listPilhas(OBRA_ID);
    expect(result[0].contaminacao).toBeNull();
    expect(result[0].status).toBe("disponivel");
  });

  it("não aborta se query de levantamentos falhar — perde volume, preserva status", async () => {
    // T-106: volume/massa dependem do levantamento; status e contaminação
    // não — vêm do cadastro, então sobrevivem à falha dessa query.
    supabaseMock = buildSupabase({
      estoque_pilha: { data: pilhaRowsFixture, error: null },
      vw_pilha_ultimo_levantamento: {
        data: [],
        error: { message: "permission denied" },
      },
    });
    const result = await listPilhas(OBRA_ID);
    expect(result).toHaveLength(2);
    expect(result.every((p) => p.volume_m3 === null)).toBe(true);
    expect(result.find((p) => p.id === PILHA_ID_A)!.status).toBe("disponivel");
    expect(result.find((p) => p.id === PILHA_ID_B)!.status).toBe("atencao");
  });

  it("lat/lng null em pilha sem georef passam direto", async () => {
    supabaseMock = buildSupabase({
      estoque_pilha: { data: [pilhaRowsFixture[1]], error: null },
    });
    const [pilha] = await listPilhas(OBRA_ID);
    expect(pilha.latitude).toBeNull();
    expect(pilha.longitude).toBeNull();
  });

  it("resolve usina_nome quando pilha tem usina_id (T-97)", async () => {
    supabaseMock = buildSupabase({
      estoque_pilha: {
        data: [{ ...pilhaRowsFixture[0], usina_id: "usina-1" }],
        error: null,
      },
      vw_pilha_ultimo_levantamento: { data: [], error: null },
      usina: { data: [{ id: "usina-1", nome: "Usina Central" }], error: null },
    });
    const [pilha] = await listPilhas(OBRA_ID);
    expect(pilha.usina_id).toBe("usina-1");
    expect(pilha.usina_nome).toBe("Usina Central");
  });

  it("usina_nome null quando pilha é avulsa (sem usina_id)", async () => {
    supabaseMock = buildSupabase({
      estoque_pilha: { data: [pilhaRowsFixture[0]], error: null },
      vw_pilha_ultimo_levantamento: { data: [], error: null },
    });
    const [pilha] = await listPilhas(OBRA_ID);
    expect(pilha.usina_id).toBeNull();
    expect(pilha.usina_nome).toBeNull();
  });
});

// --- getPilha (T-20 — implementação real) ---------------------------------

describe("getPilha", () => {
  const pilhaRowFixture = {
    id: PILHA_ID_A,
    nome: "Pilha Norte",
    rodovia: "BR-116",
    km: "KM 100",
    municipio: "Curitiba",
    sentido: "crescente",
    cerca_tela: "telada",
    tipo_estoque: "definitivo",
    latitude: -25.4,
    longitude: -49.3,
    observacao: "Próxima ao patio principal",
    criado_em: "2026-07-15T10:00:00Z",
    atualizado_em: "2026-07-16T12:00:00Z",
    // T-106: contaminação e qualidade vêm do cadastro da pilha.
    contaminacao: "limpo",
    teor_cap_residual_percent: null,
    umidade_percent: null,
    finos_percent: null,
  };

  it("retorna null quando pilha não existe (RLS filtrou ou soft-delete)", async () => {
    supabaseMock = buildSupabase({
      estoque_pilha: { data: null, error: null },
    });
    const result = await getPilha(PILHA_ID_A, OBRA_ID);
    expect(result).toBeNull();
  });

  it("retorna null e loga quando supabase devolve erro", async () => {
    supabaseMock = buildSupabase({
      estoque_pilha: { data: null, error: { message: "RLS denied" } },
    });
    const result = await getPilha(PILHA_ID_A, OBRA_ID);
    expect(result).toBeNull();
  });

  it("happy path — mescla pilha + último levantamento, com a massa da visão", async () => {
    supabaseMock = buildSupabase({
      estoque_pilha: { data: pilhaRowFixture, error: null },
      vw_pilha_ultimo_levantamento: {
        data: {
          pilha_id: PILHA_ID_A,
          volume_m3: 100,
          densidade: null,
          massa_t: 150,
          densidade_usada: 1.5,
          densidade_origem: "literatura",
          contaminacao: "limpo",
          data: "2026-07-16",
        },
        error: null,
      },
    });
    const result = await getPilha(PILHA_ID_A, OBRA_ID);
    expect(result).not.toBeNull();
    expect(result!.id).toBe(PILHA_ID_A);
    expect(result!.nome).toBe("Pilha Norte");
    expect(result!.volume_m3).toBe(100);
    expect(result!.densidade).toBe(1.5);
    expect(result!.massa_t).toBe(150);
    expect(result!.densidade_origem).toBe("literatura");
    expect(result!.contaminacao).toBe("limpo");
    expect(result!.status).toBe("disponivel");
    expect(result!.sentido).toBe("crescente");
    expect(result!.cerca_tela).toBe("telada");
    expect(result!.tipo_estoque).toBe("definitivo");
    expect(result!.observacao).toBe("Próxima ao patio principal");
    expect(result!.criado_por_nome).toBeNull(); // fixture sem criado_por
  });

  it("resolve usina_nome e criado_por_nome quando presentes (T-97)", async () => {
    supabaseMock = buildSupabase({
      estoque_pilha: {
        data: { ...pilhaRowFixture, usina_id: "usina-1", criado_por: "user-1" },
        error: null,
      },
      vw_pilha_ultimo_levantamento: { data: null, error: null },
      usina: { data: { nome: "Usina Central" }, error: null },
      app_user: { data: { nome: "João Operador" }, error: null },
    });
    const result = await getPilha(PILHA_ID_A, OBRA_ID);
    expect(result!.usina_id).toBe("usina-1");
    expect(result!.usina_nome).toBe("Usina Central");
    expect(result!.criado_por_nome).toBe("João Operador");
  });

  it("sem levantamento — volume/massa/densidade null, status disponivel", async () => {
    supabaseMock = buildSupabase({
      estoque_pilha: { data: pilhaRowFixture, error: null },
      vw_pilha_ultimo_levantamento: { data: null, error: null },
    });
    const result = await getPilha(PILHA_ID_A, OBRA_ID);
    expect(result).not.toBeNull();
    expect(result!.volume_m3).toBeNull();
    expect(result!.densidade).toBeNull();
    expect(result!.massa_t).toBeNull();
    expect(result!.status).toBe("disponivel");
  });

  it("T-106: contaminação organica NO CADASTRO deriva status 'atencao'", async () => {
    supabaseMock = buildSupabase({
      estoque_pilha: {
        data: { ...pilhaRowFixture, contaminacao: "organica" },
        error: null,
      },
      vw_pilha_ultimo_levantamento: { data: null, error: null },
    });
    const result = await getPilha(PILHA_ID_A, OBRA_ID);
    expect(result!.status).toBe("atencao");
    expect(result!.contaminacao).toBe("organica");
  });

  it("0265: a contaminação do último levantamento vale mais que a do cadastro; volta quando um levantamento limpo chega", async () => {
    // O T-106 lia só o cadastro porque o levantamento não era gravado; desde o T-117 é, e a pilha contaminada não mudava.
    supabaseMock = buildSupabase({
      estoque_pilha: {
        data: { ...pilhaRowFixture, contaminacao: "limpo" },
        error: null,
      },
      vw_pilha_ultimo_levantamento: {
        data: { pilha_id: PILHA_ID_A, volume_m3: 80, densidade: 1.4, massa_t: 112, densidade_usada: 1.4, densidade_origem: "levantamento", contaminacao: "organica", data: "2026-07-14" },
        error: null,
      },
    });
    const result = await getPilha(PILHA_ID_A, OBRA_ID);
    expect(result!.contaminacao).toBe("organica");
    expect(result!.status).toBe("atencao");
    expect(result!.volume_m3).toBe(80);
  });

  it("T-106: campos de qualidade chegam no detalhe", async () => {
    supabaseMock = buildSupabase({
      estoque_pilha: {
        data: {
          ...pilhaRowFixture,
          teor_cap_residual_percent: 4.5,
          umidade_percent: 3.2,
          finos_percent: 6,
        },
        error: null,
      },
      vw_pilha_ultimo_levantamento: { data: null, error: null },
    });
    const result = await getPilha(PILHA_ID_A, OBRA_ID);
    expect(result!.teor_cap_residual_percent).toBe(4.5);
    expect(result!.umidade_percent).toBe(3.2);
    expect(result!.finos_percent).toBe(6);
  });
});

// --- listLevantamentosByPilha (T-20) --------------------------------------

describe("listLevantamentosByPilha", () => {
  it("retorna [] quando supabase devolve erro", async () => {
    supabaseMock = buildSupabase({
      levantamento_rap: { data: null, error: { message: "RLS denied" } },
    });
    const result = await listLevantamentosByPilha(PILHA_ID_A, OBRA_ID);
    expect(result).toEqual([]);
  });

  it("retorna [] quando não há levantamentos", async () => {
    supabaseMock = buildSupabase({
      levantamento_rap: { data: [], error: null },
    });
    const result = await listLevantamentosByPilha(PILHA_ID_A, OBRA_ID);
    expect(result).toEqual([]);
  });

  it("happy path — retorna levantamentos preservando ordem DESC", async () => {
    supabaseMock = buildSupabase({
      levantamento_rap: {
        data: [
          {
            id: "lev-1",
            data: "2026-07-15",
            volume_m3: 100,
            densidade: 1.5,
            contaminacao: "limpo",
            observacao: null,
            criado_em: "2026-07-15T10:00:00Z",
            criado_por: null,
          },
          {
            id: "lev-2",
            data: "2026-06-01",
            volume_m3: 90,
            densidade: 1.4,
            contaminacao: "organica",
            observacao: "Material estranho identificado",
            criado_em: "2026-06-01T10:00:00Z",
            criado_por: "user-1",
          },
        ],
        error: null,
      },
      app_user: {
        data: [{ id: "user-1", nome: "João Operador" }],
        error: null,
      },
    });
    const result = await listLevantamentosByPilha(PILHA_ID_A, OBRA_ID);
    expect(result).toHaveLength(2);
    expect(result[0].id).toBe("lev-1");
    expect(result[0].volume_m3).toBe(100);
    expect(result[1].id).toBe("lev-2");
    expect(result[1].criado_por_nome).toBe("João Operador"); // batch resolucion
  });

  it("resolve criado_por em batch — null quando usuário não encontrado", async () => {
    supabaseMock = buildSupabase({
      levantamento_rap: {
        data: [
          {
            id: "lev-x",
            data: "2026-07-15",
            volume_m3: 50,
            densidade: null,
            contaminacao: null,
            observacao: null,
            criado_em: "2026-07-15T10:00:00Z",
            criado_por: "ghost-user",
          },
        ],
        error: null,
      },
      app_user: { data: [], error: null }, // usuário não existe
    });
    const result = await listLevantamentosByPilha(PILHA_ID_A, OBRA_ID);
    expect(result[0].criado_por_nome).toBeNull();
  });
});

// --- listLotesByPilha (T-20) ----------------------------------------------

describe("listLotesByPilha", () => {
  it("retorna [] quando supabase devolve erro", async () => {
    supabaseMock = buildSupabase({
      lote_usinagem: { data: null, error: { message: "RLS denied" } },
    });
    const result = await listLotesByPilha(PILHA_ID_A, OBRA_ID);
    expect(result).toEqual([]);
  });

  it("retorna [] quando pilha não foi reutilizada por nenhum lote", async () => {
    supabaseMock = buildSupabase({
      lote_usinagem: { data: [], error: null },
    });
    const result = await listLotesByPilha(PILHA_ID_A, OBRA_ID);
    expect(result).toEqual([]);
  });

  it("happy path — retorna lotes com ticket, status, data e quantidade", async () => {
    supabaseMock = buildSupabase({
      lote_usinagem: {
        data: [
          {
            id: "lote-1",
            ticket: "L-2026-001",
            status: "liberado",
            data_usinagem: "2026-07-15",
            quantidade_usinada_t: 42.5,
          },
          {
            id: "lote-2",
            ticket: "L-2026-002",
            status: "rascunho",
            data_usinagem: "2026-07-16",
            quantidade_usinada_t: null,
          },
        ],
        error: null,
      },
    });
    const result = await listLotesByPilha(PILHA_ID_A, OBRA_ID);
    expect(result).toHaveLength(2);
    expect(result[0].ticket).toBe("L-2026-001");
    expect(result[0].status).toBe("liberado");
    expect(result[1].ticket).toBe("L-2026-002");
    expect(result[1].quantidade_usinada_t).toBeNull();
  });
});

// --- createPilha ----------------------------------------------------------

describe("createPilha", () => {
  it("chama RPC create_pilha com args recebidos", async () => {
    rpc.mockResolvedValueOnce({
      data: { id: "new-pilha-id" },
      error: null,
    });
    const result = await createPilha({
      p_nome: "Pilha Teste",
      p_obra_id: OBRA_ID,
      p_latitude: -23.5,
      p_longitude: -46.6,
    });
    expect(rpc).toHaveBeenCalledWith("create_pilha", {
      p_nome: "Pilha Teste",
      p_obra_id: OBRA_ID,
      p_latitude: -23.5,
      p_longitude: -46.6,
    });
    expect(result).toEqual({ id: "new-pilha-id" });
  });

  it("traduz duplicate key para pt-BR", async () => {
    rpc.mockResolvedValueOnce({
      data: null,
      error: { message: 'duplicate key value violates unique constraint "uq_pilha_obra_nome"' },
    });
    const result = await createPilha({
      p_nome: "Pilha Norte",
      p_obra_id: OBRA_ID,
    });
    expect(result.error).toMatch(/Já existe uma pilha com este nome/);
  });

  it("traduz acesso negado do RPC (raise 42501)", async () => {
    rpc.mockResolvedValueOnce({
      data: null,
      error: { message: "Acesso negado à obra 00000..." },
    });
    const result = await createPilha({
      p_nome: "Pilha X",
      p_obra_id: OBRA_ID,
    });
    expect(result.error).toMatch(/Acesso negado/);
  });

  it("traduz lat/lng inconsistente (raise 23514 do RPC)", async () => {
    rpc.mockResolvedValueOnce({
      data: null,
      error: { message: "Latitude e longitude devem ser informados juntos..." },
    });
    const result = await createPilha({
      p_nome: "Pilha X",
      p_obra_id: OBRA_ID,
    });
    expect(result.error).toMatch(/Latitude e longitude/);
  });

  it("erro genérico cai em fallback 'Falha ao salvar pilha.'", async () => {
    rpc.mockResolvedValueOnce({
      data: null,
      error: { message: "connection refused" },
    });
    const result = await createPilha({
      p_nome: "Pilha X",
      p_obra_id: OBRA_ID,
    });
    expect(result.error).toBe("Falha ao salvar pilha.");
  });

  it("retorna erro se data retornada não tem id", async () => {
    rpc.mockResolvedValueOnce({ data: {}, error: null });
    const result = await createPilha({
      p_nome: "Pilha X",
      p_obra_id: OBRA_ID,
    });
    expect(result.error).toMatch(/sem ID retornado/);
  });
});

// --- listPilhasForSelect (T-97 — select "Pátio de destino" da Fresagem) ---

describe("listPilhasForSelect", () => {
  it("retorna [] quando supabase devolve erro", async () => {
    supabaseMock = buildSupabase({
      estoque_pilha: { data: null, error: { message: "RLS denied" } },
    });
    expect(await listPilhasForSelect(OBRA_ID)).toEqual([]);
  });

  it("retorna id/nome das pilhas ativas ordenadas por nome", async () => {
    supabaseMock = buildSupabase({
      estoque_pilha: {
        data: [{ id: PILHA_ID_A, nome: "Pilha Norte" }],
        error: null,
      },
    });
    expect(await listPilhasForSelect(OBRA_ID)).toEqual([
      { id: PILHA_ID_A, nome: "Pilha Norte" },
    ]);
  });
});

// --- listPilhasEstradaForSelect (T-98 — select "Pilha de origem" da Transferência) ---

describe("listPilhasEstradaForSelect", () => {
  it("retorna [] quando supabase devolve erro", async () => {
    supabaseMock = buildSupabase({
      estoque_pilha: { data: null, error: { message: "RLS denied" } },
    });
    expect(await listPilhasEstradaForSelect(OBRA_ID)).toEqual([]);
  });

  it("retorna id/nome das pilhas de estrada (usina_id is null)", async () => {
    supabaseMock = buildSupabase({
      estoque_pilha: {
        data: [{ id: PILHA_ID_A, nome: "Pilha Norte" }],
        error: null,
      },
    });
    expect(await listPilhasEstradaForSelect(OBRA_ID)).toEqual([
      { id: PILHA_ID_A, nome: "Pilha Norte" },
    ]);
  });
});

// --- deriveStatus (helper exposto) ----------------------------------------

describe("deriveStatus", () => {
  it("retorna 'atencao' para contaminacao='organica'", () => {
    expect(deriveStatus("organica")).toBe("atencao");
  });

  it("retorna 'atencao' para contaminacao='inorganica'", () => {
    expect(deriveStatus("inorganica")).toBe("atencao");
  });

  it("retorna 'disponivel' para contaminacao='limpo'", () => {
    expect(deriveStatus("limpo")).toBe("disponivel");
  });

  it("retorna 'disponivel' para null (sem levantamento)", () => {
    expect(deriveStatus(null)).toBe("disponivel");
  });

  it("retorna 'disponivel' para valor desconhecido", () => {
    expect(deriveStatus("whatever")).toBe("disponivel");
  });
});

// --- getDisponibilidadeRap (T-21) ----------------------------------------

describe("getDisponibilidadeRap", () => {
  it("retorna null quando pilha não existe (RLS filtrou ou soft-delete)", async () => {
    supabaseMock = buildSupabase({
      estoque_pilha: { data: null, error: null },
    });
    const result = await getDisponibilidadeRap(PILHA_ID_A, OBRA_ID);
    expect(result).toBeNull();
  });

  it("retorna null quando supabase devolve erro na leitura da pilha", async () => {
    supabaseMock = buildSupabase({
      estoque_pilha: { data: null, error: { message: "RLS denied" } },
    });
    const result = await getDisponibilidadeRap(PILHA_ID_A, OBRA_ID);
    expect(result).toBeNull();
  });

  it("happy path — pilha + último levantamento + SUM lotes", async () => {
    supabaseMock = buildSupabase({
      estoque_pilha: {
        data: { id: PILHA_ID_A, nome: "Pilha Norte" },
        error: null,
      },
      vw_pilha_ultimo_levantamento: {
        data: { volume_m3: 100, densidade: 1.5 },
        error: null,
      },
      lote_usinagem: {
        data: [
          { quantidade_usinada_t: 30 },
          { quantidade_usinada_t: 20 },
        ],
        error: null,
      },
    });
    const result = await getDisponibilidadeRap(PILHA_ID_A, OBRA_ID);
    expect(result).not.toBeNull();
    expect(result!.pilha_id).toBe(PILHA_ID_A);
    expect(result!.nome).toBe("Pilha Norte");
    expect(result!.volume_m3).toBe(100);
    expect(result!.densidade).toBe(1.5);
    expect(result!.massa_disponivel_t).toBe(150); // 100 * 1.5
    expect(result!.massa_consumida_t).toBe(50); // 30 + 20
  });

  it("sem levantamento — massa_disponivel_t null (não há como validar)", async () => {
    supabaseMock = buildSupabase({
      estoque_pilha: {
        data: { id: PILHA_ID_A, nome: "Pilha Norte" },
        error: null,
      },
      vw_pilha_ultimo_levantamento: { data: null, error: null },
      lote_usinagem: { data: [], error: null },
    });
    const result = await getDisponibilidadeRap(PILHA_ID_A, OBRA_ID);
    expect(result).not.toBeNull();
    expect(result!.volume_m3).toBe(0);
    expect(result!.densidade).toBeNull();
    expect(result!.massa_disponivel_t).toBeNull();
    expect(result!.massa_consumida_t).toBe(0);
  });

  it("levantamento com densidade null — massa_disponivel_t null", async () => {
    supabaseMock = buildSupabase({
      estoque_pilha: {
        data: { id: PILHA_ID_A, nome: "Pilha Norte" },
        error: null,
      },
      vw_pilha_ultimo_levantamento: {
        data: { volume_m3: 100, densidade: null },
        error: null,
      },
      lote_usinagem: { data: [], error: null },
    });
    const result = await getDisponibilidadeRap(PILHA_ID_A, OBRA_ID);
    expect(result!.massa_disponivel_t).toBeNull();
  });

  it("SUM client-side trata quantidade_usinada_t null como 0", async () => {
    supabaseMock = buildSupabase({
      estoque_pilha: {
        data: { id: PILHA_ID_A, nome: "Pilha Norte" },
        error: null,
      },
      vw_pilha_ultimo_levantamento: {
        data: { volume_m3: 100, densidade: 1.5 },
        error: null,
      },
      lote_usinagem: {
        // Lote rascunho sem quantidade ainda definida — null deve contar como 0.
        data: [{ quantidade_usinada_t: null }, { quantidade_usinada_t: 50 }],
        error: null,
      },
    });
    const result = await getDisponibilidadeRap(PILHA_ID_A, OBRA_ID);
    expect(result!.massa_consumida_t).toBe(50);
  });

  it("não aborta se query de levantamento falhar — loga e continua", async () => {
    supabaseMock = buildSupabase({
      estoque_pilha: {
        data: { id: PILHA_ID_A, nome: "Pilha Norte" },
        error: null,
      },
      vw_pilha_ultimo_levantamento: {
        data: null,
        error: { message: "permission denied" },
      },
      lote_usinagem: { data: [], error: null },
    });
    const result = await getDisponibilidadeRap(PILHA_ID_A, OBRA_ID);
    // Não lança; retorna massa_disponivel_t null (sem levantamento válido).
    expect(result).not.toBeNull();
    expect(result!.massa_disponivel_t).toBeNull();
  });
});

// --- listPilhasForLoteSelect (T-21) --------------------------------------

describe("listPilhasForLoteSelect", () => {
  it("retorna [] quando não há pilhas ativas na obra", async () => {
    supabaseMock = buildSupabase({
      estoque_pilha: { data: [], error: null },
    });
    const result = await listPilhasForLoteSelect(OBRA_ID);
    expect(result).toEqual([]);
  });

  it("retorna [] quando supabase devolve erro", async () => {
    supabaseMock = buildSupabase({
      estoque_pilha: { data: null, error: { message: "RLS denied" } },
    });
    const result = await listPilhasForLoteSelect(OBRA_ID);
    expect(result).toEqual([]);
  });

  it("filtra pilhas sem levantamento (massa_disponivel_t null)", async () => {
    // Pilha A com levantamento, Pilha B sem — apenas A deve aparecer.
    supabaseMock = buildSupabase({
      estoque_pilha: {
        data: [
          { id: PILHA_ID_A, nome: "Pilha Norte" },
          { id: PILHA_ID_B, nome: "Pilha Sul" },
        ],
        error: null,
      },
      vw_pilha_ultimo_levantamento: { data: [], error: null }, // nenhuma tem levantamento
      lote_usinagem: { data: [], error: null },
    });
    const result = await listPilhasForLoteSelect(OBRA_ID);
    expect(result).toEqual([]);
  });

  it("happy path — massa_disponivel_t e massa_consumida_t somados por pilha_id", async () => {
    // T-113: agora batch — os fixtures precisam de `pilha_id` explícito
    // (antes, `getDisponibilidadeRap` consultava por id via `.eq`, o mock
    // não precisava diferenciar; agora é 1 query `.in()` pra todas as pilhas).
    supabaseMock = buildSupabase({
      estoque_pilha: {
        data: [
          { id: PILHA_ID_A, nome: "Pilha Norte" },
          { id: PILHA_ID_B, nome: "Pilha Sul" },
        ],
        error: null,
      },
      vw_pilha_ultimo_levantamento: {
        // Só a pilha A tem levantamento — B deve sair filtrada no resultado.
        data: [{ pilha_id: PILHA_ID_A, volume_m3: 100, densidade: 1.5 }],
        error: null,
      },
      lote_usinagem: {
        data: [
          { pilha_id: PILHA_ID_A, quantidade_usinada_t: 30 },
          { pilha_id: PILHA_ID_A, quantidade_usinada_t: 20 },
        ],
        error: null,
      },
    });
    const result = await listPilhasForLoteSelect(OBRA_ID);
    expect(result).toHaveLength(1);
    expect(result[0].pilha_id).toBe(PILHA_ID_A);
    expect(result[0].massa_disponivel_t).toBe(150); // 100 * 1.5
    expect(result[0].massa_consumida_t).toBe(50); // 30 + 20
  });

  it("T-113: nº de queries fica CONSTANTE (3) independente do nº de pilhas — regressão do N+1", async () => {
    // Antes do T-113: 1 (pilhas) + 3×N (getDisponibilidadeRap por pilha via
    // Promise.all). Com 20 pilhas seriam 61 chamadas a `.from()`. Depois: 3
    // TOTAIS, não importa quantas pilhas existam na obra.
    const muitasPilhas = Array.from({ length: 20 }, (_, i) => ({
      id: `pilha-${i}`,
      nome: `Pilha ${i}`,
    }));
    supabaseMock = buildSupabase({
      estoque_pilha: { data: muitasPilhas, error: null },
      vw_pilha_ultimo_levantamento: { data: [], error: null },
      lote_usinagem: { data: [], error: null },
    });
    const fromCalls: string[] = [];
    const originalFrom = supabaseMock.from;
    supabaseMock.from = ((table: string) => {
      fromCalls.push(table);
      return originalFrom(table);
    }) as typeof supabaseMock.from;

    await listPilhasForLoteSelect(OBRA_ID);

    expect(fromCalls).toHaveLength(3);
    expect(fromCalls).toEqual([
      "estoque_pilha",
      "vw_pilha_ultimo_levantamento",
      "lote_usinagem",
    ]);
  });
});

// --- listPilhaFotos / attachPilhaFoto (T-110) ------------------------------

describe("listPilhaFotos", () => {
  it("retorna [] sem chamar storage quando não há anexos", async () => {
    const createSignedUrls = vi.fn();
    supabaseMock = {
      ...buildSupabase({ anexo: { data: [], error: null } }),
      storage: { from: () => ({ createSignedUrls }) },
    } as unknown as ReturnType<typeof buildSupabase>;

    expect(await listPilhaFotos("pilha-1")).toEqual([]);
    expect(createSignedUrls).not.toHaveBeenCalled();
  });

  it("faz 1 chamada createSignedUrls em lote e mapeia URL de volta por storage_key", async () => {
    const createSignedUrls = vi.fn().mockResolvedValue({
      data: [
        { path: "t/o/pilha-1/a.jpg", signedUrl: "https://x/a.jpg", error: null },
        { path: "t/o/pilha-1/b.jpg", signedUrl: "https://x/b.jpg", error: null },
      ],
      error: null,
    });
    supabaseMock = {
      ...buildSupabase({
        anexo: {
          data: [
            { id: "f-1", storage_key: "t/o/pilha-1/a.jpg", nome_arquivo: "a.jpg" },
            { id: "f-2", storage_key: "t/o/pilha-1/b.jpg", nome_arquivo: "b.jpg" },
          ],
          error: null,
        },
      }),
      storage: { from: () => ({ createSignedUrls }) },
    } as unknown as ReturnType<typeof buildSupabase>;

    const rows = await listPilhaFotos("pilha-1");

    expect(createSignedUrls).toHaveBeenCalledTimes(1);
    expect(createSignedUrls).toHaveBeenCalledWith(
      ["t/o/pilha-1/a.jpg", "t/o/pilha-1/b.jpg"],
      3600
    );
    expect(rows.find((r) => r.id === "f-1")!.url).toBe("https://x/a.jpg");
    expect(rows.find((r) => r.id === "f-2")!.url).toBe("https://x/b.jpg");
  });

  it("url vira string vazia (não lança) quando createSignedUrls falha", async () => {
    supabaseMock = {
      ...buildSupabase({
        anexo: {
          data: [{ id: "f-1", storage_key: "t/o/pilha-1/a.jpg", nome_arquivo: "a.jpg" }],
          error: null,
        },
      }),
      storage: {
        from: () => ({
          createSignedUrls: vi.fn().mockResolvedValue({ data: null, error: { message: "boom" } }),
        }),
      },
    } as unknown as ReturnType<typeof buildSupabase>;

    const rows = await listPilhaFotos("pilha-1");
    expect(rows[0].url).toBe("");
  });

  it("retorna [] quando a query de anexo falha", async () => {
    supabaseMock = buildSupabase({
      anexo: { data: null, error: { message: "RLS denied" } },
    });
    expect(await listPilhaFotos("pilha-1")).toEqual([]);
  });
});

describe("attachPilhaFoto", () => {
  const FILE = new File(["fake"], "foto.jpg", { type: "image/jpeg" });

  it("retorna error quando tenant não resolvível", async () => {
    supabaseMock = {
      ...buildSupabase({ app_user: { data: null, error: null } }),
      storage: { from: () => ({ upload: vi.fn() }) },
    } as unknown as ReturnType<typeof buildSupabase>;

    const result = await attachPilhaFoto({ pilhaId: "pilha-1", obraId: OBRA_ID, file: FILE });
    expect(result.error).toBeTruthy();
  });

  it("upload falha → retorna error sem tentar inserir anexo", async () => {
    const insert = vi.fn();
    supabaseMock = {
      ...buildSupabase({ app_user: { data: { tenant_id: "tenant-1" }, error: null } }),
      storage: {
        from: () => ({
          upload: vi.fn().mockResolvedValue({ error: { message: "bucket cheio" } }),
        }),
      },
      from: (table: string) => {
        if (table === "anexo") return { insert };
        return buildSupabase({ app_user: { data: { tenant_id: "tenant-1" }, error: null } }).from(table);
      },
    } as unknown as ReturnType<typeof buildSupabase>;

    const result = await attachPilhaFoto({ pilhaId: "pilha-1", obraId: OBRA_ID, file: FILE });
    expect(result.error).toBe("Falha no upload da foto.");
    expect(insert).not.toHaveBeenCalled();
  });

  it("sucesso: upload + insert em anexo com entidade_tipo='pilha'", async () => {
    const upload = vi.fn().mockResolvedValue({ error: null });
    const insert = vi.fn().mockReturnValue({
      select: () => ({
        single: () => Promise.resolve({ data: { id: "anexo-1" }, error: null }),
      }),
    });
    supabaseMock = {
      ...buildSupabase({}),
      storage: { from: () => ({ upload }) },
      from: (table: string) => {
        if (table === "anexo") return { insert };
        if (table === "app_user") {
          return { select: () => makeChain({ data: { tenant_id: "tenant-1" }, error: null }) };
        }
        return buildSupabase({}).from(table);
      },
    } as unknown as ReturnType<typeof buildSupabase>;

    const result = await attachPilhaFoto({ pilhaId: "pilha-1", obraId: OBRA_ID, file: FILE });

    expect(result.id).toBe("anexo-1");
    expect(upload).toHaveBeenCalledTimes(1);
    expect(insert).toHaveBeenCalledWith(
      expect.objectContaining({
        tenant_id: "tenant-1",
        obra_id: OBRA_ID,
        entidade_tipo: "pilha",
        entidade_id: "pilha-1",
        nome_arquivo: "foto.jpg",
      })
    );
  });

  describe("envio único (0203)", () => {
    const ENVIO = "9b1f6c1e-3c2a-4d57-8a77-2f0c6f5a1e11";
    // Banco fictício: guarda o que foi inserido e responde à conferência do envio repetido como o banco responderia.
    function banco() {
      const gravados = new Map<string, Record<string, unknown>>();
      const upload = vi.fn().mockResolvedValue({ error: null });
      const insert = vi.fn((row: Record<string, unknown>) => {
        const id = String(row.id ?? `auto-${gravados.size}`);
        gravados.set(id, row);
        return { select: () => ({ single: () => Promise.resolve({ data: { id }, error: null }) }) };
      });
      const select = () => {
        const filtros: Record<string, unknown> = {};
        const cadeia = {
          eq: (c: string, v: unknown) => ((filtros[c] = v), cadeia),
          maybeSingle: () => Promise.resolve({ data: gravados.has(String(filtros.id)) ? { id: filtros.id } : null, error: null }),
        };
        return cadeia;
      };
      supabaseMock = {
        ...buildSupabase({}),
        storage: { from: () => ({ upload }) },
        from: (table: string) => {
          if (table === "anexo") return { insert, select };
          if (table === "app_user") return { select: () => makeChain({ data: { tenant_id: "tenant-1" }, error: null }) };
          return buildSupabase({}).from(table);
        },
      } as unknown as ReturnType<typeof buildSupabase>;
      return { gravados, upload };
    }

    it("mesmo envio duas vezes: uma linha só, mesmo anexo, um arquivo só", async () => {
      const { gravados, upload } = banco();
      const a = await attachPilhaFoto({ pilhaId: "pilha-1", obraId: OBRA_ID, file: FILE, envioId: ENVIO });
      const b = await attachPilhaFoto({ pilhaId: "pilha-1", obraId: OBRA_ID, file: FILE, envioId: ENVIO });
      expect(a).toEqual({ id: ENVIO });
      expect(b).toEqual({ id: ENVIO });
      expect(gravados.size).toBe(1);
      expect(upload).toHaveBeenCalledTimes(1);
    });

    it("envios diferentes: duas linhas", async () => {
      const { gravados } = banco();
      await attachPilhaFoto({ pilhaId: "pilha-1", obraId: OBRA_ID, file: FILE, envioId: ENVIO });
      await attachPilhaFoto({ pilhaId: "pilha-1", obraId: OBRA_ID, file: FILE, envioId: "1c9d3a52-7b6e-4f10-9a21-5d8e0b7c4f33" });
      expect(gravados.size).toBe(2);
    });
  });

  it("insert falha → retorna error amigável (foto já subiu)", async () => {
    const upload = vi.fn().mockResolvedValue({ error: null });
    const insert = vi.fn().mockReturnValue({
      select: () => ({
        single: () => Promise.resolve({ data: null, error: { message: "boom" } }),
      }),
    });
    supabaseMock = {
      ...buildSupabase({}),
      storage: { from: () => ({ upload }) },
      from: (table: string) => {
        if (table === "anexo") return { insert };
        if (table === "app_user") {
          return { select: () => makeChain({ data: { tenant_id: "tenant-1" }, error: null }) };
        }
        return buildSupabase({}).from(table);
      },
    } as unknown as ReturnType<typeof buildSupabase>;

    const result = await attachPilhaFoto({ pilhaId: "pilha-1", obraId: OBRA_ID, file: FILE });
    expect(result.error).toBe("Foto enviada, mas falhou ao registrar o anexo.");
  });
});
