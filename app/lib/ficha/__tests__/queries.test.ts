/**
 * Testes do queries.ts do Ficha (T-40.0).
 *
 * Padrão espelhado em `lib/trecho/__tests__/queries.test.ts`:
 *   - Mock de Supabase client builder thenable recursivo.
 *   - `requireUser` mockado para retornar { id: USER_ID }.
 *   - Cada `from(table)` retorna chain com resultado configurado por tabela.
 *   - `rpc(name, args)` mockado para resolveUserContext (admin/gestor).
 *
 * Cobre:
 *   - listFichas (filters aplicados, erro, empty, success)
 *   - getFichaById (not found, success)
 *   - createFicha (tenant resolve falha, insert ok, insert erro)
 *   - updateFichaStatus (state machine + justificativa + validador)
 */
import { describe, it, expect, vi, beforeEach } from "vitest";

// --- Mocks ----------------------------------------------------------------

type QueryResult = { data: unknown; error: unknown };
const eqCalls: [string, unknown][] = [];
interface Chain extends QueryResult {
  eq: (col?: string, v?: unknown) => Chain;
  neq: () => Chain;
  gte: () => Chain;
  lte: () => Chain;
  in: () => Chain;
  is: () => Chain;
  or: () => Chain;
  order: () => Chain;
  limit: () => Chain;
  select: (cols?: unknown) => Chain;
  maybeSingle: () => Promise<QueryResult>;
  single: () => Promise<QueryResult>;
  update: () => Chain & { select: () => Chain; eq: () => Chain; is: () => Chain };
  insert: () => Chain & { select: () => Chain };
}

function makeChain(result: QueryResult): Chain {
  const chain: Chain = {
    data: result.data,
    error: result.error,
    eq: (col?: string, v?: unknown) => {
      eqCalls.push([col as string, v]);
      return makeChain(result);
    },
    neq: () => makeChain(result),
    gte: () => makeChain(result),
    lte: () => makeChain(result),
    in: () => makeChain(result),
    is: () => makeChain(result),
    or: () => makeChain(result),
    order: () => makeChain(result),
    limit: () => makeChain(result),
    select: () => makeChain(result),
    maybeSingle: () => Promise.resolve(result),
    single: () => Promise.resolve(result),
    insert: () => makeChain(result),
    update: () => makeChain(result),
  };
  return chain;
}

/**
 * Builder table-aware: cada `from(table)` retorna chain com resultado
 * configurado. Para insert+single (createXxx), encadeia `.select("id").single()`.
 * Para update+single (updateXxxBody), encadeia `.update(patch).eq().select().single()`.
 */
function buildSupabase(
  fromResults: Record<string, QueryResult>,
  rpcResults: Record<string, unknown> = {}
) {
  return {
    from: (table: string) => {
      const result = fromResults[table] ?? { data: null, error: null };
      const chain = makeChain(result);
      const insertChain = {
        ...makeChain(result),
        select: () => makeChain(result),
        single: () => Promise.resolve(result),
      };
      const updateChain = {
        ...makeChain(result),
        select: () => makeChain(result),
        eq: () => updateChain,
        is: () => updateChain,
        not: () => updateChain,
        single: () => Promise.resolve(result),
      };
      return {
        ...chain,
        insert: () => insertChain,
        update: () => updateChain,
      };
    },
    rpc: (name: string) => {
      const data = rpcResults[name] ?? false;
      // RPC retorna objeto com data/error similar ao from()
      return Promise.resolve({
        data,
        error: null as unknown,
      });
    },
  };
}

let supabaseMock: ReturnType<typeof buildSupabase>;
const requireUserMock = vi.fn();

vi.mock("@/lib/supabase-server", () => ({
  createServerClient: async () => supabaseMock,
}));

// resolveUserContext mora em lib/auth desde a AUD-C; aqui fica a função REAL
// (o teste exercita as RPCs is_tenant_admin / user_is_gestor_for_obra mockadas).
vi.mock("@/lib/auth", async (orig) => ({
  resolveUserContext: (await orig<typeof import("@/lib/auth")>()).resolveUserContext,
  requireUser: async () => requireUserMock(),
}));

const updateNfeStatusMock = vi.fn(
  async (..._args: unknown[]): Promise<{ ok: boolean; error?: string }> => ({ ok: true })
);
// T-250 fatia 3: escopo da obra para lote (testado em lib/lote/__tests__/escopo.test.ts).
vi.mock("@/lib/lote/escopo", () => ({ filtroLotesDaObra: async (_s: unknown, obraId: string) => `obra_id.eq.${obraId}` }));
vi.mock("@/lib/nfe/queries", () => ({
  updateNfeStatus: (...args: unknown[]) => updateNfeStatusMock(...args),
}));

// P3 — guard de fe_habilitada em createFicha. Default: todas habilitadas
// (opt-out), como o resolvedor real faria sem nenhuma linha configurada.
// O teste de rejeição sobrescreve pra excluir "FE17".
const listFeCodesHabilitadasMock = vi.fn(async (_obraId: string | null) => [
  "FE02", "FE07", "FE08", "FE14", "FE15", "FE17", "FE18", "FE19",
  "FE20", "FE21", "FE22", "FE24", "FE33", "FE34",
]);
vi.mock("@/lib/fe_habilitada/queries", () => ({
  listFeCodesHabilitadas: (obraId: string | null) => listFeCodesHabilitadasMock(obraId),
}));

const calcularParaGravarMock = vi.fn(async (..._a: unknown[]) => ({
  resultado_calc: { x: 1 },
  inconsistencias: [],
  limites_aplicados: {},
}));
vi.mock("@/lib/ficha/calculo", () => ({
  calcularParaGravar: (...a: unknown[]) => calcularParaGravarMock(...a),
}));

const recalcularGmmMock = vi.fn(async (..._a: unknown[]) => ({ recalculadas: 0, falhas: 0 }));
vi.mock("@/lib/ficha/recalculo_gmm", () => ({ recalcularFichasDaGmm: (...a: unknown[]) => recalcularGmmMock(...a) }));
const conferirTracoMock = vi.fn(async (..._a: unknown[]): Promise<{ erro?: string }> => ({}));
vi.mock("@/lib/ficha/traco", () => ({ conferirTraco: (...a: unknown[]) => conferirTracoMock(...a) }));

const criarNcMock = vi.fn(async (..._a: unknown[]): Promise<{ ok: boolean; error?: string }> => ({ ok: true }));
vi.mock("@/lib/tarefa/nc/queries", () => ({ criarNcAutomatica: (...a: unknown[]) => criarNcMock(...a) }));

import {
  listFichas,
  getFichaById,
  listVersoesByFichaId,
  createFicha,
  updateFichaStatus,
  updateFichaBody,
  updateFichaLote,
  buildNcTitulo,
  buildNcDescricao,
  type NcFichaContexto,
} from "../queries";
import { FICHA_FILTERS_DEFAULT } from "../schema";
import type { FichaInsertPayload } from "../schema";

// --- Fixtures --------------------------------------------------------------

const OBRA_ID = "00000000-0000-0000-0000-000000000001";
const FICHA_ID = "11111111-1111-1111-1111-111111111111";
const USER_ID = "77777777-7777-7777-7777-777777777777";
const TENANT_ID = "88888888-8888-8888-8888-888888888888";

const validInsertPayload: FichaInsertPayload = {
  tenant_id: TENANT_ID,
  obra_id: OBRA_ID,
  fe_code: "FE17",
  familia: "ligantes",
  variante: null,
  unidade: "Lab Central",
  obra: "Obra X",
  rodovia: null,
  pista: null,
  registro_num: null,
  estaca_km: "423+500",
  faixa: null,
  posicao: null,
  hora_ensaio: null,
  contrato: "Contrato 001/2026",
  data_coleta: "2026-08-01",
  data_ensaio: "2026-08-02",
  atributos: {},
  resultado_bruto: {},
  nfe_id: null,
  etapa_obra_id: null,
  comentario_etapa: null,
  ensaio_id: null,
  projeto_dosagem_id: null,
  lote_usinagem_id: null,
  criado_por: USER_ID,
};

beforeEach(() => {
  eqCalls.length = 0;
  requireUserMock.mockReset();
  requireUserMock.mockResolvedValue({ id: USER_ID });
  updateNfeStatusMock.mockClear();
  updateNfeStatusMock.mockResolvedValue({ ok: true });
  listFeCodesHabilitadasMock.mockClear();
  listFeCodesHabilitadasMock.mockResolvedValue([
    "FE02", "FE07", "FE08", "FE14", "FE15", "FE17", "FE18", "FE19",
    "FE20", "FE21", "FE22", "FE24", "FE33", "FE34",
  ]);
});

// ============================================================================
// listFichas
// ============================================================================

describe("listFichas", () => {
  it("retorna [] quando supabase retorna erro", async () => {
    supabaseMock = buildSupabase({
      ficha_en_saio: { data: null, error: { message: "RLS denied" } },
    });
    const result = await listFichas(OBRA_ID, FICHA_FILTERS_DEFAULT);
    expect(result).toEqual([]);
  });

  it("retorna [] quando não há fichas", async () => {
    supabaseMock = buildSupabase({
      ficha_en_saio: { data: [], error: null },
    });
    const result = await listFichas(OBRA_ID, FICHA_FILTERS_DEFAULT);
    expect(result).toEqual([]);
  });

  it("mapeia rows e computa badge_status a partir do status", async () => {
    supabaseMock = buildSupabase({
      ficha_en_saio: {
        data: [
          {
            id: FICHA_ID,
            unique_id: "FE17-2026-000001",
            fe_code: "FE17",
            familia: "ligantes",
            variante: null,
            unidade: "Lab",
            obra: "Obra X",
            estaca_km: "423+500",
            contrato: "C001",
            data_coleta: "2026-08-01",
            data_ensaio: "2026-08-02",
            status: "validado",
            parecer: "aprovado",
            versao: 1,
            criado_em: "2026-08-01T10:00:00Z",
          },
        ],
        error: null,
      },
    });
    const result = await listFichas(OBRA_ID, FICHA_FILTERS_DEFAULT);
    expect(result).toHaveLength(1);
    expect(result[0].id).toBe(FICHA_ID);
    expect(result[0].status).toBe("validado");
    expect(result[0].badge_status).toBe("aprovado");
  });

  describe("T-234 — rodovia, conformidade e fila", () => {
    const base = {
      unique_id: null, fe_code: "FE17", familia: "ligantes", variante: null, unidade: "Lab", obra: "Obra X",
      estaca_km: "1+000", contrato: "C1", data_coleta: "2026-08-01", data_ensaio: "2026-08-02",
      status: "em_ensaio", parecer: null, versao: 1, criado_em: "2026-08-01T10:00:00Z",
    };
    const linhas = [
      { ...base, id: "a", rodovia: "BR-116", resultado_calc: { pen_status: 1 } },
      { ...base, id: "b", rodovia: "BR-101", resultado_calc: { pen_status: 0 } },
      { ...base, id: "c", rodovia: "BR-116", resultado_calc: {} },
    ];

    it("cada linha traz rodovia e conformidade calculada do resultado", async () => {
      supabaseMock = buildSupabase({ ficha_en_saio: { data: linhas, error: null } });
      const r = await listFichas(OBRA_ID, FICHA_FILTERS_DEFAULT);
      expect(r.map((x) => [x.id, x.rodovia, x.conformidade])).toEqual([
        ["a", "BR-116", "conforme"],
        ["b", "BR-101", "nao_conforme"],
        ["c", "BR-116", "sem_status"],
      ]);
    });

    it("filtro de conformidade é aplicado no servidor (pós-leitura)", async () => {
      supabaseMock = buildSupabase({ ficha_en_saio: { data: linhas, error: null } });
      const r = await listFichas(OBRA_ID, { ...FICHA_FILTERS_DEFAULT, conformidade: "nao_conforme" });
      expect(r.map((x) => x.id)).toEqual(["b"]);
    });

    it("rodovia chega ao banco como filtro de igualdade", async () => {
      supabaseMock = buildSupabase({ ficha_en_saio: { data: linhas, error: null } });
      await listFichas(OBRA_ID, { ...FICHA_FILTERS_DEFAULT, rodovia: "BR-116" });
      expect(eqCalls).toContainEqual(["rodovia", "BR-116"]);
    });
  });

  it("status desconhecido cai para 'rascunho'", async () => {
    supabaseMock = buildSupabase({
      ficha_en_saio: {
        data: [
          {
            id: FICHA_ID,
            unique_id: null,
            fe_code: "FE99",
            familia: "ligantes",
            variante: null,
            unidade: "Lab",
            obra: "Obra X",
            estaca_km: "423+500",
            contrato: "C001",
            data_coleta: "2026-08-01",
            data_ensaio: "2026-08-02",
            status: "INEXISTENTE",
            parecer: null,
            versao: 1,
            criado_em: "2026-08-01T10:00:00Z",
          },
        ],
        error: null,
      },
    });
    const result = await listFichas(OBRA_ID, FICHA_FILTERS_DEFAULT);
    expect(result[0].status).toBe("rascunho");
    expect(result[0].badge_status).toBe("rascunho");
  });
});

// ============================================================================
// getFichaById
// ============================================================================

describe("getFichaById", () => {
  it("retorna null quando não encontra (RLS)", async () => {
    supabaseMock = buildSupabase({
      ficha_en_saio: { data: null, error: null },
    });
    const result = await getFichaById(FICHA_ID, OBRA_ID);
    expect(result).toBeNull();
  });

  it("retorna null em erro", async () => {
    supabaseMock = buildSupabase({
      ficha_en_saio: { data: null, error: { message: "any" } },
    });
    const result = await getFichaById(FICHA_ID, OBRA_ID);
    expect(result).toBeNull();
  });

  it("retorna detalhe completo + badge_status", async () => {
    supabaseMock = buildSupabase({
      ficha_en_saio: {
        data: {
          id: FICHA_ID,
          unique_id: "FE17-2026-000001",
          fe_code: "FE17",
          familia: "ligantes",
          variante: null,
          unidade: "Lab",
          obra: "Obra X",
          rodovia: "BR-116",
          pista: null,
          registro_num: null,
          estaca_km: "423+500",
          faixa: null,
          posicao: null,
          hora_ensaio: null,
          contrato: "C001",
          data_coleta: "2026-08-01",
          data_ensaio: "2026-08-02",
          atributos: { fornecedor: "XYZ" },
          resultado_bruto: { r1: 65 },
          resultado_calc: { media: 65 },
          inconsistencias: null,
          status: "em_ensaio",
          parecer: null,
          versao: 2,
          motivo_reprovacao: null,
          coletado_por: null,
          ensaiado_por: null,
          validado_por: null,
          validado_em: null,
          ensaio_id: null,
          projeto_dosagem_id: null,
          lote_usinagem_id: null,
          criado_por: USER_ID,
          criado_em: "2026-08-01T10:00:00Z",
          atualizado_em: "2026-08-02T10:00:00Z",
        },
        error: null,
      },
    });
    const result = await getFichaById(FICHA_ID, OBRA_ID);
    expect(result).not.toBeNull();
    expect(result!.id).toBe(FICHA_ID);
    expect(result!.status).toBe("em_ensaio");
    expect(result!.badge_status).toBe("em-execucao");
    expect(result!.atributos).toEqual({ fornecedor: "XYZ" });
    expect(result!.versao).toBe(2);
  });
});

// ============================================================================
// listVersoesByFichaId
// ============================================================================

describe("listVersoesByFichaId", () => {
  it("retorna [] em erro", async () => {
    supabaseMock = buildSupabase({
      ficha_en_saio_versao: { data: null, error: { message: "any" } },
    });
    const result = await listVersoesByFichaId(FICHA_ID);
    expect(result).toEqual([]);
  });

  it("mapeia versões ordenadas", async () => {
    supabaseMock = buildSupabase({
      ficha_en_saio_versao: {
        data: [
          {
            id: "v2",
            versao: 2,
            atributos: { a: 1 },
            resultado_bruto: { r1: 65 },
            resultado_calc: { media: 65 },
            alterado_por: USER_ID,
            alterado_em: "2026-08-02T10:00:00Z",
            motivo: "auto-save",
          },
        ],
        error: null,
      },
    });
    const result = await listVersoesByFichaId(FICHA_ID);
    expect(result).toHaveLength(1);
    expect(result[0].versao).toBe(2);
    expect(result[0].motivo).toBe("auto-save");
  });

  it("T-248: resolve o nome do autor pelo app_user (não deixa só o UUID)", async () => {
    supabaseMock = buildSupabase({
      ficha_en_saio_versao: {
        data: [
          { id: "v2", versao: 2, atributos: {}, resultado_bruto: {}, resultado_calc: null, alterado_por: USER_ID, alterado_em: "2026-08-02T10:00:00Z", motivo: null },
          { id: "v1", versao: 1, atributos: {}, resultado_bruto: {}, resultado_calc: null, alterado_por: "sem-cadastro", alterado_em: "2026-08-01T10:00:00Z", motivo: null },
        ],
        error: null,
      },
      app_user: { data: [{ id: USER_ID, nome: "Maria Souza" }], error: null },
    });
    const result = await listVersoesByFichaId(FICHA_ID);
    expect(result[0].alterado_por_nome).toBe("Maria Souza");
    expect(result[1].alterado_por_nome).toBeNull();
  });

  it("T-248: falha ao ler app_user não derruba o histórico (nome fica nulo)", async () => {
    supabaseMock = buildSupabase({
      ficha_en_saio_versao: {
        data: [{ id: "v1", versao: 1, atributos: {}, resultado_bruto: {}, resultado_calc: null, alterado_por: USER_ID, alterado_em: "2026-08-01T10:00:00Z", motivo: null }],
        error: null,
      },
      app_user: { data: null, error: { message: "rls" } },
    });
    const result = await listVersoesByFichaId(FICHA_ID);
    expect(result).toHaveLength(1);
    expect(result[0].alterado_por_nome).toBeNull();
  });
});

// ============================================================================
// createFicha
// ============================================================================

describe("createFicha — ensaio repetido (0241)", () => {
  it("grava a NC que a ficha repete; ficha comum não leva a chave (banco antigo não tem a coluna)", async () => {
    const enviados: Record<string, unknown>[] = [];
    const preparar = () => {
      const base = buildSupabase({
        app_user: { data: { tenant_id: "tenant-1" }, error: null },
        ficha_en_saio: { data: { id: FICHA_ID, unique_id: "U" }, error: null },
      });
      const de = base.from;
      supabaseMock.from = ((t: string) => {
        const c = de(t) as unknown as Record<string, unknown>;
        if (t !== "ficha_en_saio") return c;
        const inserir = c.insert as (v: Record<string, unknown>) => unknown;
        c.insert = (v: Record<string, unknown>) => (enviados.push(v), inserir.call(c, v));
        return c;
      }) as typeof supabaseMock.from;
    };
    preparar();
    await createFicha(OBRA_ID, { ...validInsertPayload, repete_nc_id: "nc-1" });
    preparar();
    await createFicha(OBRA_ID, validInsertPayload);
    expect(enviados[0]).toMatchObject({ repete_nc_id: "nc-1" });
    expect(enviados[1]).not.toHaveProperty("repete_nc_id");
  });
});

describe("createFicha", () => {
  it("S4.9: grava resultado_calc ao nascer", async () => {
    calcularParaGravarMock.mockClear();
    let inserido: Record<string, unknown> = {};
    supabaseMock = buildSupabase({
      app_user: { data: { tenant_id: TENANT_ID }, error: null },
      ficha_en_saio: { data: { id: FICHA_ID, unique_id: "u" }, error: null },
    });
    const orig = supabaseMock.from;
    supabaseMock.from = ((t: string) => {
      const r = orig(t);
      const ins = r.insert;
      r.insert = ((v: Record<string, unknown>) => ((inserido = v), ins())) as typeof r.insert;
      return r;
    }) as typeof supabaseMock.from;
    await createFicha(OBRA_ID, validInsertPayload);
    expect(calcularParaGravarMock).toHaveBeenCalledWith(
      expect.objectContaining({ feCode: "FE17", obraId: OBRA_ID })
    );
    expect(inserido.resultado_calc).toEqual({ x: 1 });
    expect(inserido.inconsistencias).toEqual([]);
    expect(inserido.limites_aplicados).toEqual({});
  });

  it("retorna error quando tenant não resolvível", async () => {
    supabaseMock = buildSupabase({
      app_user: { data: null, error: { message: "any" } },
    });
    const result = await createFicha(OBRA_ID, validInsertPayload);
    expect(result.error).toBeTruthy();
    expect(result.id).toBeUndefined();
  });

  it("retorna { id, unique_id } em insert com sucesso", async () => {
    supabaseMock = buildSupabase({
      app_user: { data: { tenant_id: TENANT_ID }, error: null },
      ficha_en_saio: {
        data: { id: FICHA_ID, unique_id: "FE17-2026-000001" },
        error: null,
      },
    });
    const result = await createFicha(OBRA_ID, validInsertPayload);
    expect(result.id).toBe(FICHA_ID);
    expect(result.unique_id).toBe("FE17-2026-000001");
  });

  it("retorna error quando insert falha (RLS / CHECK constraint)", async () => {
    supabaseMock = buildSupabase({
      app_user: { data: { tenant_id: TENANT_ID }, error: null },
      ficha_en_saio: {
        data: null,
        error: { message: "violates row-level security policy" },
      },
    });
    const result = await createFicha(OBRA_ID, validInsertPayload);
    expect(result.error).toContain("Acesso negado");
    expect(result.id).toBeUndefined();
  });

  // P3 — defense in depth: API rejeita fe_code desabilitado pra obra,
  // mesmo que a UI de /fichas/nova não devesse ter oferecido a opção.
  it("retorna error quando a FE não está habilitada para a obra, sem tocar o insert", async () => {
    listFeCodesHabilitadasMock.mockResolvedValue([
      "FE02", "FE07", "FE08", "FE14", "FE15", "FE18", "FE19",
      "FE20", "FE21", "FE22", "FE24", "FE33", "FE34",
    ]); // sem FE17
    supabaseMock = buildSupabase({
      app_user: { data: { tenant_id: TENANT_ID }, error: null },
      ficha_en_saio: { data: { id: FICHA_ID }, error: null },
    });
    const result = await createFicha(OBRA_ID, validInsertPayload); // fe_code: "FE17"
    expect(result.error).toContain("FE17");
    expect(result.id).toBeUndefined();
  });
});

// ============================================================================
// updateFichaStatus — state machine + role + justificativa
// ============================================================================

describe("updateFichaStatus", () => {
  it("retorna error quando ficha não encontrada (RLS)", async () => {
    supabaseMock = buildSupabase(
      { ficha_en_saio: { data: null, error: null } },
      {}
    );
    const result = await updateFichaStatus(FICHA_ID, OBRA_ID, "validado");
    expect(result.error).toContain("não encontrada");
  });

  it("retorna error em transição proibida (rascunho → validado)", async () => {
    supabaseMock = buildSupabase(
      {
        ficha_en_saio: {
          data: { id: FICHA_ID, status: "rascunho" },
          error: null,
        },
      },
      { is_tenant_admin: true, user_is_gestor_for_obra: true }
    );
    const result = await updateFichaStatus(FICHA_ID, OBRA_ID, "validado");
    expect(result.error).toContain("não é permitida");
    // T-214 D1: texto de usuário em português simples, sem jargão nem código de status.
    expect(result.error).not.toMatch(/máquina de estados/i);
    expect(result.error).toBe('A mudança de "Rascunho" para "Validado" não é permitida para esta ficha.');
  });

  it("retorna error quando destino exige validador e user não é", async () => {
    supabaseMock = buildSupabase(
      {
        ficha_en_saio: {
          data: { id: FICHA_ID, status: "em_ensaio" },
          error: null,
        },
      },
      { is_tenant_admin: false, user_is_gestor_for_obra: false }
    );
    const result = await updateFichaStatus(FICHA_ID, OBRA_ID, "validado");
    expect(result.error).toContain("validador");
  });

  it("retorna error quando destino exige justificativa e não vem", async () => {
    supabaseMock = buildSupabase(
      {
        ficha_en_saio: {
          data: { id: FICHA_ID, status: "em_ensaio" },
          error: null,
        },
      },
      { is_tenant_admin: true, user_is_gestor_for_obra: false }
    );
    const result = await updateFichaStatus(FICHA_ID, OBRA_ID, "reprovado", {
      justificativa: "curto",
    });
    expect(result.error).toContain("Justificativa obrigatória");
  });

  // 2026-08-29: "validado" entrou em exigeJustificativaFicha (DS §6.3 ação
  // irreversível) — antes era opcional.
  it("retorna error quando validado não vem com justificativa", async () => {
    supabaseMock = buildSupabase(
      {
        ficha_en_saio: {
          data: { id: FICHA_ID, status: "em_ensaio" },
          error: null,
        },
      },
      { is_tenant_admin: true, user_is_gestor_for_obra: false }
    );
    const result = await updateFichaStatus(FICHA_ID, OBRA_ID, "validado");
    expect(result.error).toContain("Justificativa obrigatória");
  });

  it("S4.9: grava resultado_calc na transição de status (validado sem passar pela grade)", async () => {
    calcularParaGravarMock.mockClear();
    let patch: Record<string, unknown> = {};
    supabaseMock = buildSupabase(
      { ficha_en_saio: { data: { id: FICHA_ID, status: "em_ensaio", fe_code: "FE99", atributos: { a: 1 }, resultado_bruto: { b: 2 }, projeto_dosagem_id: "d1" }, error: null } },
      { is_tenant_admin: true, user_is_gestor_for_obra: false }
    );
    const orig = supabaseMock.from;
    supabaseMock.from = ((t: string) => {
      const r = orig(t);
      const up = r.update;
      r.update = ((v: Record<string, unknown>) => ((patch = v), up())) as typeof r.update;
      return r;
    }) as typeof supabaseMock.from;
    const result = await updateFichaStatus(FICHA_ID, OBRA_ID, "validado", {
      justificativa: "Todos os parâmetros dentro da faixa de aceitação.",
    });
    expect(result.status).toBe("validado");
    expect(calcularParaGravarMock).toHaveBeenCalledWith(
      expect.objectContaining({ feCode: "FE99", obraId: OBRA_ID, projetoDosagemId: "d1", atributos: { a: 1 }, resultadoBruto: { b: 2 } })
    );
    expect(patch.resultado_calc).toEqual({ x: 1 });
    expect(patch.status).toBe("validado");
  });

  it("sucesso: em_ensaio → validado com admin + justificativa longa", async () => {
    supabaseMock = buildSupabase(
      {
        ficha_en_saio: {
          data: { id: FICHA_ID, status: "em_ensaio" },
          error: null,
        },
      },
      { is_tenant_admin: true, user_is_gestor_for_obra: false }
    );
    const result = await updateFichaStatus(FICHA_ID, OBRA_ID, "validado", {
      justificativa: "Todos os parâmetros dentro da faixa de aceitação.",
    });
    expect(result.id).toBe(FICHA_ID);
    expect(result.status).toBe("validado");
  });

  // T-204: o auto-save aceita rascunho parcial; a completude é cobrada aqui.
  it("validado é recusado enquanto houver campo obrigatório vazio na ficha catalogada", async () => {
    supabaseMock = buildSupabase(
      {
        ficha_en_saio: {
          data: { id: FICHA_ID, status: "em_ensaio", fe_code: "FE19", variante: null, resultado_bruto: {} },
          error: null,
        },
      },
      { is_tenant_admin: true, user_is_gestor_for_obra: false }
    );
    const result = await updateFichaStatus(FICHA_ID, OBRA_ID, "validado", {
      justificativa: "Todos os parâmetros dentro da faixa de aceitação.",
    });
    expect(result.error).toContain("campos obrigatórios");
    expect(result.status).toBeUndefined();
  });

  it("FE18 sem nenhum registro não valida: mensagem em português cita Registros", async () => {
    supabaseMock = buildSupabase(
      {
        ficha_en_saio: {
          data: { id: FICHA_ID, status: "em_ensaio", fe_code: "FE18", variante: null, resultado_bruto: { registros: [] } },
          error: null,
        },
      },
      { is_tenant_admin: true, user_is_gestor_for_obra: false }
    );
    const result = await updateFichaStatus(FICHA_ID, OBRA_ID, "validado", {
      justificativa: "Todos os parâmetros dentro da faixa de aceitação.",
    });
    expect(result.error).toBe(
      "Para validar, lance ao menos uma linha em Registros de temperatura (1 linha por caminhão)."
    );
    expect(result.status).toBeUndefined();
  });

  it("FE12 vazia não valida; uma fração completa valida", async () => {
    const ficha = (bruto: Record<string, unknown>) =>
      buildSupabase(
        { ficha_en_saio: { data: { id: FICHA_ID, status: "em_ensaio", fe_code: "FE12", variante: null, resultado_bruto: bruto }, error: null } },
        { is_tenant_admin: true, user_is_gestor_for_obra: false }
      );
    const justificativa = "Todos os parâmetros dentro da faixa de aceitação.";
    supabaseMock = ficha({});
    const vazia = await updateFichaStatus(FICHA_ID, OBRA_ID, "validado", { justificativa });
    expect(vazia.error).toBe("Para validar, preencha ao menos uma fração: % retido e as medidas dos grãos.");
    expect(vazia.status).toBeUndefined();
    supabaseMock = ficha({ ret_pct_75: 40, graos_75: [{ c_mm: 20, e_mm: 10 }] });
    const ok = await updateFichaStatus(FICHA_ID, OBRA_ID, "validado", { justificativa });
    expect(ok.error).toBeUndefined();
    expect(ok.status).toBe("validado");
  });

  it("FE18 com 1 registro valida", async () => {
    supabaseMock = buildSupabase(
      {
        ficha_en_saio: {
          data: {
            id: FICHA_ID,
            status: "em_ensaio",
            fe_code: "FE18",
            variante: null,
            resultado_bruto: { registros: [{ temp_mistura_1: 160 }] },
          },
          error: null,
        },
      },
      { is_tenant_admin: true, user_is_gestor_for_obra: false }
    );
    const result = await updateFichaStatus(FICHA_ID, OBRA_ID, "validado", {
      justificativa: "Todos os parâmetros dentro da faixa de aceitação.",
    });
    expect(result.error).toBeUndefined();
    expect(result.status).toBe("validado");
  });

  it("reprovar não exige ficha completa", async () => {
    supabaseMock = buildSupabase(
      {
        ficha_en_saio: {
          data: { id: FICHA_ID, status: "em_ensaio", fe_code: "FE19", variante: null, resultado_bruto: {} },
          error: null,
        },
      },
      { is_tenant_admin: true, user_is_gestor_for_obra: false }
    );
    const result = await updateFichaStatus(FICHA_ID, OBRA_ID, "reprovado", {
      justificativa: "Amostra contaminada, ensaio interrompido no laboratório.",
    });
    expect(result.status).toBe("reprovado");
  });

  it("sucesso: em_ensaio → reprovado com justificativa longa + admin", async () => {
    supabaseMock = buildSupabase(
      {
        ficha_en_saio: {
          data: { id: FICHA_ID, status: "em_ensaio" },
          error: null,
        },
      },
      { is_tenant_admin: true, user_is_gestor_for_obra: false }
    );
    const result = await updateFichaStatus(FICHA_ID, OBRA_ID, "reprovado", {
      justificativa: "Resultado de penetração fora da faixa de aceitação.",
      parecer: "reprovado",
    });
    expect(result.id).toBe(FICHA_ID);
    expect(result.status).toBe("reprovado");
  });

  it("sucesso: operador (sem role) pode descartar (não exige validador)", async () => {
    supabaseMock = buildSupabase(
      {
        ficha_en_saio: {
          data: { id: FICHA_ID, status: "em_coleta" },
          error: null,
        },
      },
      { is_tenant_admin: false, user_is_gestor_for_obra: false }
    );
    const result = await updateFichaStatus(FICHA_ID, OBRA_ID, "descartado", {
      justificativa: "Coleta cancelada por erro de identificação da amostra.",
    });
    expect(result.id).toBe(FICHA_ID);
  });

  // --------------------------------------------------------------------------
  // Sync NF-e ↔ ficha (unificação Recebimento de Carga, 2026-08-27)
  // --------------------------------------------------------------------------

  it("sync: validado com nfe_id chama updateNfeStatus(nfeId, obraId, 'valido')", async () => {
    supabaseMock = buildSupabase(
      {
        ficha_en_saio: {
          data: { id: FICHA_ID, status: "em_ensaio", nfe_id: "nfe-1" },
          error: null,
        },
      },
      { is_tenant_admin: true, user_is_gestor_for_obra: false }
    );
    const result = await updateFichaStatus(FICHA_ID, OBRA_ID, "validado", {
      justificativa: "Todos os parâmetros dentro da faixa de aceitação.",
    });
    expect(result.status).toBe("validado");
    expect(updateNfeStatusMock).toHaveBeenCalledWith("nfe-1", OBRA_ID, "valido");
  });

  it("sync: reprovado com nfe_id chama updateNfeStatus(nfeId, obraId, 'bloqueado')", async () => {
    supabaseMock = buildSupabase(
      {
        ficha_en_saio: {
          data: { id: FICHA_ID, status: "em_ensaio", nfe_id: "nfe-1" },
          error: null,
        },
      },
      { is_tenant_admin: true, user_is_gestor_for_obra: false }
    );
    const result = await updateFichaStatus(FICHA_ID, OBRA_ID, "reprovado", {
      justificativa: "Resultado de penetração fora da faixa de aceitação.",
    });
    expect(result.status).toBe("reprovado");
    expect(updateNfeStatusMock).toHaveBeenCalledWith("nfe-1", OBRA_ID, "bloqueado");
  });

  it("sync: ficha sem nfe_id NÃO chama updateNfeStatus", async () => {
    supabaseMock = buildSupabase(
      {
        ficha_en_saio: {
          data: { id: FICHA_ID, status: "em_ensaio", nfe_id: null },
          error: null,
        },
      },
      { is_tenant_admin: true, user_is_gestor_for_obra: false }
    );
    await updateFichaStatus(FICHA_ID, OBRA_ID, "validado", {
      justificativa: "Todos os parâmetros dentro da faixa de aceitação.",
    });
    expect(updateNfeStatusMock).not.toHaveBeenCalled();
  });

  it("sync: transição que não é validado/reprovado NÃO chama updateNfeStatus mesmo com nfe_id", async () => {
    supabaseMock = buildSupabase(
      {
        ficha_en_saio: {
          data: { id: FICHA_ID, status: "em_coleta", nfe_id: "nfe-1" },
          error: null,
        },
      },
      { is_tenant_admin: false, user_is_gestor_for_obra: false }
    );
    await updateFichaStatus(FICHA_ID, OBRA_ID, "em_ensaio");
    expect(updateNfeStatusMock).not.toHaveBeenCalled();
  });

  it("sync: falha do updateNfeStatus NÃO desfaz a transição da ficha (best-effort)", async () => {
    updateNfeStatusMock.mockResolvedValue({ ok: false, error: "boom" });
    supabaseMock = buildSupabase(
      {
        ficha_en_saio: {
          data: { id: FICHA_ID, status: "em_ensaio", nfe_id: "nfe-1" },
          error: null,
        },
      },
      { is_tenant_admin: true, user_is_gestor_for_obra: false }
    );
    const result = await updateFichaStatus(FICHA_ID, OBRA_ID, "validado", {
      justificativa: "Todos os parâmetros dentro da faixa de aceitação.",
    });
    expect(result.id).toBe(FICHA_ID);
    expect(result.status).toBe("validado");
    expect(result.error).toBeUndefined();
  });

  // T-214 B-05: duas pessoas ao mesmo tempo. O UPDATE só vale se o status
  // ainda for o que foi lido; senão a transição sairia da máquina de estados.
  it("B-05: status mudou entre a leitura e a gravação → recusa, sem efeito colateral", async () => {
    const filtrosUpdate: [string, unknown][] = [];
    const linha = { id: FICHA_ID, status: "em_ensaio", nfe_id: "nfe-1" };
    const leitura = makeChain({ data: linha, error: null });
    const updateChain: Record<string, unknown> = {
      eq: (col: string, v: unknown) => {
        filtrosUpdate.push([col, v]);
        return updateChain;
      },
      is: (col: string, v: unknown) => {
        filtrosUpdate.push([col, v]);
        return updateChain;
      },
      select: () => updateChain,
      maybeSingle: () => Promise.resolve({ data: null, error: null }),
    };
    supabaseMock = {
      from: (tabela: string) =>
        tabela === "ficha_en_saio"
          ? { ...leitura, update: () => updateChain }
          : makeChain({ data: [], error: null }),
      rpc: (name: string) =>
        Promise.resolve({ data: name === "is_tenant_admin", error: null }),
    } as unknown as ReturnType<typeof buildSupabase>;

    const result = await updateFichaStatus(FICHA_ID, OBRA_ID, "validado", {
      justificativa: "Todos os parâmetros dentro da faixa de aceitação.",
    });

    expect(filtrosUpdate).toContainEqual(["status", "em_ensaio"]);
    expect(result.error).toMatch(/mudou de status/);
    expect(result.status).toBeUndefined();
    expect(updateNfeStatusMock).not.toHaveBeenCalled();
  });
});

// DECISÃO-364 e 368: validar ficha com resultado Não conforme abre a NC; devolver para correção não abre.
describe("updateFichaStatus: não conforme e devolução", () => {
  const MOTIVO = "Conferir a massa do corpo de prova e refazer a leitura.";
  let patch: Record<string, unknown>;
  const montar = (ficha: Record<string, unknown>, rpcs: Record<string, unknown> = { is_tenant_admin: true }) => {
    patch = {};
    supabaseMock = buildSupabase(
      { ficha_en_saio: { data: { id: FICHA_ID, status: "em_ensaio", fe_code: "FE99", codigo_exibicao: "PCS-000001", estaca_km: "1+000", contrato: "C1", ...ficha }, error: null } },
      rpcs
    );
    const orig = supabaseMock.from;
    supabaseMock.from = ((t: string) => {
      const r = orig(t);
      const up = r.update;
      r.update = ((v: Record<string, unknown>) => ((patch = v), up())) as typeof r.update;
      return r;
    }) as typeof supabaseMock.from;
  };
  const calcula = (resultado_calc: Record<string, unknown>) =>
    calcularParaGravarMock.mockResolvedValueOnce({ resultado_calc, inconsistencias: [], limites_aplicados: {} } as never);
  beforeEach(() => {
    criarNcMock.mockClear();
    updateNfeStatusMock.mockResolvedValue({ ok: true });
  });

  it("validar com resultado Não conforme abre a NC e diz isso no título", async () => {
    montar({});
    calcula({ gc_status: 0 });
    const r = await updateFichaStatus(FICHA_ID, OBRA_ID, "validado", { justificativa: MOTIVO });
    expect(r.status).toBe("validado");
    expect(criarNcMock).toHaveBeenCalledTimes(1);
    expect(criarNcMock).toHaveBeenCalledWith(
      expect.objectContaining({ fichaId: FICHA_ID, obraId: OBRA_ID, titulo: "NC — PCS-000001 validada com resultado Não conforme" })
    );
  });

  it("validar sem justificativa limpa o motivo da devolução anterior (não vira justificativa da validação)", async () => {
    montar({ motivo_reprovacao: MOTIVO });
    const comFicha = supabaseMock.from;
    const regra = { tenant_id: "t", obra_id: null, gate_code: "validar_ficha", exige_gestor: true, exige_justificativa: false };
    const comRegra = buildSupabase({ gate_regra: { data: [regra], error: null } }).from;
    supabaseMock.from = ((t: string) => (t === "gate_regra" ? comRegra(t) : comFicha(t))) as typeof supabaseMock.from;
    const r = await updateFichaStatus(FICHA_ID, OBRA_ID, "validado");
    expect(r.status).toBe("validado");
    expect(patch.motivo_reprovacao).toBeNull();
  });

  it("sem cálculo novo, vale o cálculo já salvo na ficha", async () => {
    montar({ resultado_calc: { gc_status: 0 } });
    calcularParaGravarMock.mockRejectedValueOnce(new Error("sem cálculo"));
    await updateFichaStatus(FICHA_ID, OBRA_ID, "validado", { justificativa: MOTIVO });
    expect(criarNcMock).toHaveBeenCalledTimes(1);
  });

  it.each([[{ gc_status: 1 }], [{ x: 1 }]])("validar conforme ou sem status não abre NC (%o)", async (calc) => {
    montar({});
    calcula(calc);
    await updateFichaStatus(FICHA_ID, OBRA_ID, "validado", { justificativa: MOTIVO });
    expect(criarNcMock).not.toHaveBeenCalled();
  });

  it("repetir o ensaio de ficha Não conforme não abre NC", async () => {
    montar({});
    calcula({ gc_status: 0 });
    await updateFichaStatus(FICHA_ID, OBRA_ID, "repetido", { justificativa: MOTIVO });
    expect(criarNcMock).not.toHaveBeenCalled();
  });

  it("devolver para correção: volta a rascunho com o motivo, sem parecer e sem NC", async () => {
    montar({});
    calcula({ gc_status: 0 });
    const r = await updateFichaStatus(FICHA_ID, OBRA_ID, "rascunho", { justificativa: MOTIVO, devolucao: true });
    expect(r.status).toBe("rascunho");
    expect(patch.motivo_reprovacao).toBe(MOTIVO);
    expect(patch).not.toHaveProperty("parecer");
    expect(criarNcMock).not.toHaveBeenCalled();
  });

  it("quem valida só devolve com motivo", async () => {
    montar({});
    const r = await updateFichaStatus(FICHA_ID, OBRA_ID, "rascunho", { justificativa: "curto" });
    expect(r.error).toMatch(/motivo da devolução/i);
    expect(patch).toEqual({});
  });

  it("quem não valida não devolve ficha dos outros em lote", async () => {
    montar({}, {});
    const r = await updateFichaStatus(FICHA_ID, OBRA_ID, "rascunho", { justificativa: MOTIVO, devolucao: true });
    expect(r.error).toMatch(/validador/);
    expect(patch).toEqual({});
  });

  it("quem preenche volta a própria ficha a rascunho sem motivo, como antes", async () => {
    montar({}, {});
    const r = await updateFichaStatus(FICHA_ID, OBRA_ID, "rascunho");
    expect(r.status).toBe("rascunho");
  });
});

// ============================================================================
// updateFichaBody
// ============================================================================

describe("densidade máxima nas gravações (DECISÃO-474)", () => {
  const montar = (ficha: Record<string, unknown>) => {
    const gravados: Record<string, unknown>[] = [];
    supabaseMock = buildSupabase(
      {
        app_user: { data: { tenant_id: TENANT_ID }, error: null },
        ficha_en_saio: { data: { id: FICHA_ID, unique_id: "u", estaca_km: "1+000", contrato: "C1", ...ficha }, error: null },
      },
      { is_tenant_admin: true }
    );
    const orig = supabaseMock.from;
    supabaseMock.from = ((t: string) => {
      const r = orig(t);
      const [ins, up] = [r.insert, r.update];
      r.insert = ((v: Record<string, unknown>) => (gravados.push(v), ins())) as typeof r.insert;
      r.update = ((v: Record<string, unknown>) => (gravados.push(v), up())) as typeof r.update;
      return r;
    }) as typeof supabaseMock.from;
    return gravados;
  };
  const comGmm = { resultado_calc: {}, inconsistencias: [], limites_aplicados: {}, atributos: { gmm_ref_origem_id: "e1" }, resultado_bruto: { rice_gmm: 2.5 } };
  beforeEach(() => {
    calcularParaGravarMock.mockClear();
    recalcularGmmMock.mockClear();
  });

  it("ficha nova com traço nasce com o valor do ensaio", async () => {
    const g = montar({});
    calcularParaGravarMock.mockResolvedValueOnce(comGmm as never);
    await createFicha(OBRA_ID, { ...validInsertPayload, projeto_dosagem_id: "t1" });
    expect(g[0]).toMatchObject({ projeto_dosagem_id: "t1", resultado_bruto: { rice_gmm: 2.5 }, atributos: { gmm_ref_origem_id: "e1" } });
  });
  it("traço de outra concessão: não cria", async () => {
    const g = montar({});
    conferirTracoMock.mockResolvedValueOnce({ erro: "fora" });
    expect((await createFicha(OBRA_ID, { ...validInsertPayload, projeto_dosagem_id: "t1" })).error).toBe("fora");
    expect(g).toHaveLength(0);
  });
  it("mudar status grava o valor que passou; encerrada que segue encerrada mantém o gravado", async () => {
    const g = montar({ status: "em_coleta", fe_code: "FE99" });
    calcularParaGravarMock.mockResolvedValueOnce(comGmm as never);
    await updateFichaStatus(FICHA_ID, OBRA_ID, "em_ensaio");
    expect(g[0]).toMatchObject({ status: "em_ensaio", resultado_bruto: { rice_gmm: 2.5 } });
    expect(calcularParaGravarMock).toHaveBeenLastCalledWith(expect.objectContaining({ manterGmm: false }));
    montar({ status: "validado", fe_code: "FE99" });
    await updateFichaStatus(FICHA_ID, OBRA_ID, "repetido", { justificativa: "Motivo com mais de vinte caracteres." });
    expect(calcularParaGravarMock).toHaveBeenLastCalledWith(expect.objectContaining({ manterGmm: true }));
  });
  it("mudar status regrava os dados só na versão lida; sem dado a regravar, não confere a versão", async () => {
    const filtros: unknown[][] = [];
    const espiar = () => {
      const orig = supabaseMock.from;
      supabaseMock.from = ((t: string) => {
        const r = orig(t);
        const up = r.update;
        r.update = (() => {
          const elo = up() as unknown as Record<string, unknown>;
          const eq = elo.eq as (...a: unknown[]) => unknown;
          elo.eq = (...a: unknown[]) => (filtros.push(a), eq(...a), elo);
          return elo;
        }) as unknown as typeof r.update;
        return r;
      }) as typeof supabaseMock.from;
    };
    montar({ status: "em_coleta", fe_code: "FE99", versao: 7 });
    espiar();
    calcularParaGravarMock.mockResolvedValueOnce(comGmm as never);
    await updateFichaStatus(FICHA_ID, OBRA_ID, "em_ensaio");
    expect(filtros).toContainEqual(["versao", 7]);
    filtros.length = 0;
    montar({ status: "em_coleta", fe_code: "FE99", versao: 7 });
    espiar();
    await updateFichaStatus(FICHA_ID, OBRA_ID, "em_ensaio");
    expect(filtros).toContainEqual(["status", "em_coleta"]);
    expect(filtros.map((f) => f[0])).not.toContain("versao");
  });
  it("ensaio de densidade máxima que deixa de valer avisa as fichas abertas; outra ficha não", async () => {
    montar({ status: "validado", fe_code: "FE34", projeto_dosagem_id: "t1" });
    await updateFichaStatus(FICHA_ID, OBRA_ID, "repetido", { justificativa: "Motivo com mais de vinte caracteres." });
    expect(recalcularGmmMock).toHaveBeenCalledWith({ id: FICHA_ID, tracoId: "t1" }, OBRA_ID);
    recalcularGmmMock.mockClear();
    montar({ status: "em_coleta", fe_code: "FE34" });
    await updateFichaStatus(FICHA_ID, OBRA_ID, "em_ensaio");
    montar({ status: "validado", fe_code: "FE22" });
    await updateFichaStatus(FICHA_ID, OBRA_ID, "repetido", { justificativa: "Motivo com mais de vinte caracteres." });
    expect(recalcularGmmMock).not.toHaveBeenCalled();
  });
});

describe("updateFichaLote (T-227 S4.8)", () => {
  const LOTE_ID = "22222222-2222-2222-2222-222222222222";
  const montar = (ficha: unknown, lote: unknown = { id: LOTE_ID }) => {
    supabaseMock = buildSupabase({
      ficha_en_saio: { data: ficha, error: null },
      lote_usinagem: { data: lote, error: null },
    });
  };

  it("liga a ficha FE20 a um lote da mesma obra", async () => {
    montar({ id: FICHA_ID, status: "rascunho", fe_code: "FE20" });
    const r = await updateFichaLote(FICHA_ID, OBRA_ID, LOTE_ID);
    expect(r.error).toBeUndefined();
  });

  it("recusa lote de outra obra (lote não encontrado na obra)", async () => {
    montar({ id: FICHA_ID, status: "rascunho", fe_code: "FE22" }, null);
    const r = await updateFichaLote(FICHA_ID, OBRA_ID, LOTE_ID);
    expect(r.error).toContain("Lote não encontrado nesta obra");
  });

  it("recusa ficha terminal", async () => {
    montar({ id: FICHA_ID, status: "validado", fe_code: "FE20" });
    const r = await updateFichaLote(FICHA_ID, OBRA_ID, LOTE_ID);
    expect(r.error).toContain("somente leitura");
  });

  it("recusa FE que não liga lote (FE18)", async () => {
    montar({ id: FICHA_ID, status: "rascunho", fe_code: "FE18" });
    const r = await updateFichaLote(FICHA_ID, OBRA_ID, LOTE_ID);
    expect(r.error).toContain("FE20 e FE22");
  });

  it("S4.10: update que não casa linha (status mudou no meio) vira erro", async () => {
    montar({ id: FICHA_ID, status: "rascunho", fe_code: "FE20" });
    const orig = supabaseMock.from;
    supabaseMock.from = ((t: string) => {
      const r = orig(t);
      if (t === "ficha_en_saio") {
        const nenhuma: Record<string, unknown> = {
          select: () => ({ maybeSingle: () => Promise.resolve({ data: null, error: null }) }),
        };
        for (const m of ["eq", "is", "not"]) nenhuma[m] = () => nenhuma;
        r.update = (() => nenhuma) as unknown as typeof r.update;
      }
      return r;
    }) as typeof supabaseMock.from;
    const r = await updateFichaLote(FICHA_ID, OBRA_ID, LOTE_ID);
    expect(r.error).toContain("mudou de status");
  });

  it("S4.11: falha na 1ª leitura da ficha não vira 'ficha não encontrada'", async () => {
    supabaseMock = buildSupabase({
      ficha_en_saio: { data: null, error: { code: "08006", message: "conexão" } },
    });
    const r = await updateFichaLote(FICHA_ID, OBRA_ID, LOTE_ID);
    expect(r.error).toBeTruthy();
    expect(r.error).not.toContain("não encontrada");
  });

  it("S4.10: falha de leitura do lote não vira 'lote não encontrado'", async () => {
    supabaseMock = buildSupabase({
      ficha_en_saio: { data: { id: FICHA_ID, status: "rascunho", fe_code: "FE20" }, error: null },
      lote_usinagem: { data: null, error: { code: "08006", message: "conexão" } },
    });
    const r = await updateFichaLote(FICHA_ID, OBRA_ID, LOTE_ID);
    expect(r.error).toBeTruthy();
    expect(r.error).not.toContain("Lote não encontrado");
  });

  it("aceita 'sem lote' (null) sem consultar o lote", async () => {
    montar({ id: FICHA_ID, status: "rascunho", fe_code: "FE20" }, null);
    const r = await updateFichaLote(FICHA_ID, OBRA_ID, null);
    expect(r.error).toBeUndefined();
  });
});

describe("createFicha — lote da obra (T-227 S4.8)", () => {
  it("recusa lote_usinagem_id de outra obra", async () => {
    supabaseMock = buildSupabase({
      app_user: { data: { tenant_id: TENANT_ID }, error: null },
      lote_usinagem: { data: null, error: null },
      ficha_en_saio: { data: { id: FICHA_ID }, error: null },
    });
    const r = await createFicha(OBRA_ID, {
      ...validInsertPayload,
      fe_code: "FE20",
      lote_usinagem_id: "22222222-2222-2222-2222-222222222222",
    });
    expect(r.error).toContain("Lote não encontrado nesta obra");
    expect(r.id).toBeUndefined();
  });
});

describe("updateFichaBody", () => {
  it("retorna { id, versao } em sucesso", async () => {
    supabaseMock = buildSupabase({
      ficha_en_saio: {
        data: { id: FICHA_ID, versao: 3 },
        error: null,
      },
    });
    const result = await updateFichaBody(FICHA_ID, OBRA_ID, {
      resultado_bruto: { r1: 70 },
    });
    expect(result.id).toBe(FICHA_ID);
    expect(result.versao).toBe(3);
  });

  it("retorna error em falha de RLS", async () => {
    supabaseMock = buildSupabase({
      ficha_en_saio: {
        data: null,
        error: { message: "violates row-level security policy" },
      },
    });
    const result = await updateFichaBody(FICHA_ID, OBRA_ID, {
      resultado_bruto: {},
    });
    expect(result.error).toContain("Acesso negado");
  });
});

// T-196: concorrência otimista + estado terminal lido do banco.
describe("updateFichaBody — versão esperada e estado do banco (T-196)", () => {
  /** Mock que registra os filtros do UPDATE e responde o SELECT de diagnóstico. */
  function mockFicha(updateRow: unknown, atual: unknown) {
    const filtros: Array<[string, string, unknown]> = [];
    const upd = {
      eq: (c: string, val: unknown) => { filtros.push(["eq", c, val]); return upd; },
      is: () => upd,
      not: (c: string, op: string, val: unknown) => { filtros.push([`not.${op}`, c, val]); return upd; },
      select: () => upd,
      maybeSingle: async () => ({ data: updateRow, error: null }),
    };
    const sel = {
      eq: () => sel,
      is: () => sel,
      maybeSingle: async () => ({ data: atual, error: null }),
    };
    supabaseMock = {
      from: () => ({ update: () => upd, select: () => sel }),
    } as unknown as typeof supabaseMock;
    return filtros;
  }

  it("filtra pela versão esperada e por status não terminal", async () => {
    const filtros = mockFicha({ id: FICHA_ID, versao: 5 }, null);
    const r = await updateFichaBody(FICHA_ID, OBRA_ID, { resultado_bruto: { a: 1 } }, 4);
    expect(r.versao).toBe(5);
    expect(filtros).toContainEqual(["eq", "versao", 4]);
    expect(filtros.some(([op, c]) => op === "not.in" && c === "status")).toBe(true);
  });

  it("versão diferente no banco → conflito, nada gravado por cima", async () => {
    mockFicha(null, { status: "em_ensaio", versao: 6 });
    const r = await updateFichaBody(FICHA_ID, OBRA_ID, { resultado_bruto: { a: 1 } }, 4);
    expect(r.conflito).toBe(true);
    expect(r.error).toContain("outra pessoa");
    expect(r.id).toBeUndefined();
  });

  it("ficha finalizada no banco → somente leitura, mesmo com o cliente dizendo rascunho", async () => {
    mockFicha(null, { status: "validado", versao: 4 });
    const r = await updateFichaBody(FICHA_ID, OBRA_ID, { resultado_bruto: { a: 1 } }, 4);
    expect(r.conflito).toBe(true);
    expect(r.error).toContain("finalizada");
  });

  it("ficha inexistente/sem acesso → erro sem conflito", async () => {
    mockFicha(null, null);
    const r = await updateFichaBody(FICHA_ID, OBRA_ID, { resultado_bruto: {} }, 1);
    expect(r.conflito).toBeUndefined();
    expect(r.error).toContain("não encontrada");
  });
});

describe("updateFichaBody — limites_aplicados (T-227 C29)", () => {
  it("repassa limites_aplicados ao update", async () => {
    let patch: Record<string, unknown> | undefined;
    const upd = {
      eq: () => upd,
      is: () => upd,
      not: () => upd,
      select: () => upd,
      maybeSingle: async () => ({ data: { id: FICHA_ID, versao: 2 }, error: null }),
    };
    supabaseMock = {
      from: () => ({ update: (p: Record<string, unknown>) => { patch = p; return upd; } }),
    } as unknown as typeof supabaseMock;
    await updateFichaBody(FICHA_ID, OBRA_ID, { limites_aplicados: { lim_x: 3 } });
    expect(patch?.limites_aplicados).toEqual({ lim_x: 3 });
  });
});

describe("buildNcTitulo / buildNcDescricao (NC automática, S3)", () => {
  const FICHA_COM_UNIQUE_ID: NcFichaContexto = {
    fe_code: "FE02",
    unique_id: "FE02-2026-000064",
    codigo_exibicao: "PCS-000064",
    rodovia: "BR-381",
    estaca_km: "km 55 (pontual)",
    contrato: "A definir",
  };

  it("título usa codigo_exibicao quando disponível (T-92 — prioridade sobre unique_id)", () => {
    expect(buildNcTitulo(FICHA_COM_UNIQUE_ID)).toBe("NC — PCS-000064 reprovada");
  });

  it("título recai no unique_id sem codigo_exibicao", () => {
    expect(
      buildNcTitulo({ ...FICHA_COM_UNIQUE_ID, codigo_exibicao: null })
    ).toBe("NC — FE02-2026-000064 reprovada");
  });

  it("título recai no fe_code sem codigo_exibicao nem unique_id", () => {
    expect(
      buildNcTitulo({ ...FICHA_COM_UNIQUE_ID, codigo_exibicao: null, unique_id: null })
    ).toBe("NC — FE02 reprovada");
  });

  it("descrição inclui rodovia, estaca, contrato e motivo", () => {
    const d = buildNcDescricao(FICHA_COM_UNIQUE_ID, "Compactação ISC/CBR e Expansão", "GC abaixo do mínimo contratual");
    expect(d).toContain("PCS-000064 (Compactação ISC/CBR e Expansão)");
    expect(d).toContain("Rodovia BR-381, km 55 (pontual).");
    expect(d).toContain("Contrato A definir.");
    expect(d).toContain("Motivo: GC abaixo do mínimo contratual");
  });

  it("sem rodovia (trecho não resolvido), usa só a estaca_km", () => {
    const d = buildNcDescricao({ ...FICHA_COM_UNIQUE_ID, rodovia: null }, "Compactação ISC/CBR e Expansão");
    expect(d).toContain("km 55 (pontual).");
    expect(d).not.toContain("Rodovia");
  });

  it("sem justificativa, não aparece 'Motivo:' na descrição", () => {
    const d = buildNcDescricao(FICHA_COM_UNIQUE_ID, "Compactação ISC/CBR e Expansão");
    expect(d).not.toContain("Motivo:");
  });
});
