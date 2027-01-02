import { describe, it, expect, vi, beforeEach } from "vitest";

// --- Mocks ----------------------------------------------------------------

/**
 * Builder thenable recursivo — cada método retorna o próprio builder, e o
 * `await` resolve para o `result` configurado. Suporta chain de qualquer
 * profundidade (select/eq/gte/lte/in/order/limit/maybeSingle/single/insert).
 *
 * Padrão adaptado de `lib/pilha/__tests__/queries.test.ts`.
 */
type QueryResult = { data: unknown; error: unknown };
interface Chain extends QueryResult {
  eq: () => Chain;
  neq: () => Chain;
  gte: () => Chain;
  lt: () => Chain;
  lte: () => Chain;
  in: () => Chain;
  is: () => Chain;
  order: () => Chain;
  limit: () => Chain;
  maybeSingle: () => Promise<QueryResult>;
  single: () => Promise<QueryResult>;
  insert: () => Chain & { select: () => Chain };
  select: (cols?: unknown) => Chain;
}

function makeChain(result: QueryResult): Chain {
  const chain: Chain = {
    data: result.data,
    error: result.error,
    eq: () => makeChain(result),
    neq: () => makeChain(result),
    gte: () => makeChain(result),
    lt: () => makeChain(result),
    lte: () => makeChain(result),
    in: () => makeChain(result),
    is: () => makeChain(result),
    order: () => makeChain(result),
    limit: () => makeChain(result),
    select: () => makeChain(result),
    maybeSingle: () => Promise.resolve(result),
    single: () => Promise.resolve(result),
    insert: () => makeChain(result),
  };
  return chain;
}

/**
 * Table-aware mock builder: cada `from(table)` retorna um builder que resolve
 * para o `{data, error}` configurado para aquela tabela.
 *
 * Para insert+single (createXxx), configuramos com `single: () => Promise.resolve(...)`.
 */
function buildSupabase(fromResults: Record<string, QueryResult>) {
  return {
    // 0199: createAplicacao grava pela função do banco; o resultado dela vem de `fromResults.__rpc_aplicacao`.
    // (só existe quando o teste informa o resultado: os outros testes do arquivo não tinham `rpc`)
    ...(fromResults.__rpc_aplicacao ? { rpc: () => Promise.resolve(fromResults.__rpc_aplicacao) } : {}),
    from: (table: string) => {
      const result = fromResults[table] ?? { data: null, error: null };
      const chain = makeChain(result);
      // .insert(payload).select("id").single() deve resolver p/ single()
      const insertChain = {
        ...makeChain(result),
        select: () => makeChain(result),
        single: () => Promise.resolve(result),
      };
      return {
        ...chain,
        insert: () => insertChain,
      };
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

// T-53 fatia 1: `../queries` virou 3 sub-domínios + `../selects`. O arquivo de
// teste continua único de propósito — splitar os testes junto mudaria a
// contagem da suíte, e o critério da fatia é que ela fique idêntica.
import {
  listAplicacoes,
  listAplicacoesGeoJson,
  listLotesForAplicacaoSelect,
  createAplicacao,
} from "../aplicacao/queries";
import { listUsinas } from "@/lib/usina/queries";
import { listEmpreiteirasForProducaoSelect } from "@/lib/empreiteira/queries";
import {
  listPeriodosMedicao,
  getPeriodoMedicao,
  createPeriodoMedicao,
} from "../periodo/queries";
import {
  listProducaoByPeriodo,
  createProducaoEtapa,
} from "../producao/queries";

// --- Fixtures --------------------------------------------------------------

const OBRA_ID = "00000000-0000-0000-0000-000000000001";
const TRECHO_ID = "11111111-1111-1111-1111-111111111111";
const LOTE_ID = "22222222-2222-2222-2222-222222222222";
const USINA_ID = "33333333-3333-3333-3333-333333333333";
const PERIODO_ID = "44444444-4444-4444-4444-444444444444";
const EMPREITEIRA_ID = "55555555-5555-5555-5555-555555555555";
const APLICACAO_ID = "66666666-6666-6666-6666-666666666666";
const USER_ID = "77777777-7777-7777-7777-777777777777";
const TENANT_ID = "88888888-8888-8888-8888-888888888888";

const trechoPayload = {
  rodovia: "BR-116",
  km_inicial: 100,
  km_final: 100.5,
  sentido: "crescente" as const,
  pista: "principal" as const,
  faixa: "faixa_1" as const,
  latitude: -23.5,
  longitude: -46.6,
  geom: { type: "Point" as const, coordinates: [-46.6, -23.5] as [number, number] },
  obra_id: OBRA_ID,
};

const aplicacaoPayload = {
  trecho_id: TRECHO_ID,
  lote_id: null,
  usina_id: null,
  data_aplicacao: "2026-07-29",
  motivo_aplicacao: "manutencao_corretiva" as const,
  espessura_mm: 50,
  area_m2: 1000,
  quantidade_t: 25,
  temperatura_c: null,
  observacao: null,
  obra_id: OBRA_ID,
};

const producaoPayload = {
  trecho_id: TRECHO_ID,
  periodo_medicao_id: PERIODO_ID,
  empreiteira_id: EMPREITEIRA_ID,
  etapa_servico: "base_pavimentacao" as const,
  etapa_outro_descricao: null,
  quantidade: 1000,
  unidade: "m3" as const,
  valor_unitario: null,
  obra_id: OBRA_ID,
};

beforeEach(() => {
  requireUserMock.mockReset();
  requireUserMock.mockResolvedValue({ id: USER_ID });
});

// ============================================================================
// listAplicacoes — listagem com 2-query join
// ============================================================================

describe("listAplicacoes", () => {
  it("retorna { rows: [], kpis: ZERO } quando supabase retorna erro", async () => {
    supabaseMock = buildSupabase({
      aplicacao_cbuq: { data: null, error: { message: "RLS denied" } },
    });
    const result = await listAplicacoes(OBRA_ID, {
      dataInicio: null,
      dataFim: null,
      usinaId: null,
      motivo: null,
    });
    expect(result.rows).toEqual([]);
    expect(result.kpis.total_aplicacoes).toBe(0);
  });

  it("retorna { rows: [], kpis: ZERO } quando não há aplicações", async () => {
    supabaseMock = buildSupabase({
      aplicacao_cbuq: { data: [], error: null },
    });
    const result = await listAplicacoes(OBRA_ID, {
      dataInicio: null,
      dataFim: null,
      usinaId: null,
      motivo: null,
    });
    expect(result.rows).toEqual([]);
  });

  it("faz join client-side trecho→aplicacao e computa KPIs", async () => {
    supabaseMock = buildSupabase({
      aplicacao_cbuq: {
        data: [
          {
            id: APLICACAO_ID,
            data_aplicacao: "2026-07-29",
            motivo_aplicacao: "manutencao_corretiva",
            espessura_mm: 50,
            area_m2: 1000,
            quantidade_t: 25,
            temperatura_c: null,
            observacao: null,
            lote_id: null,
            usina_id: null,
            trecho_id: TRECHO_ID,
            criado_em: "2026-07-29T10:00:00Z",
            lote_usinagem: null,
            usina: null,
          },
        ],
        error: null,
      },
      trecho: {
        data: [
          {
            id: TRECHO_ID,
            rodovia: "BR-116",
            km_inicial: 100,
            km_final: 100.5,
            sentido: "crescente",
            pista: "principal",
            faixa: "faixa_1",
            latitude: -23.5,
            longitude: -46.6,
          },
        ],
        error: null,
      },
    });
    const result = await listAplicacoes(OBRA_ID, {
      dataInicio: null,
      dataFim: null,
      usinaId: null,
      motivo: null,
    });
    expect(result.rows).toHaveLength(1);
    expect(result.rows[0].rodovia).toBe("BR-116");
    expect(result.rows[0].trecho_id).toBe(TRECHO_ID);
    expect(result.kpis.total_aplicacoes).toBe(1);
    expect(result.kpis.area_total_m2).toBe(1000);
    expect(result.kpis.massa_total_t).toBe(25);
    expect(result.kpis.espessura_media_mm).toBe(50);
  });

  it("T-250 6b: aplicação por descarga ainda sem área fica com área nula (em aberto) e não entra na soma de área", async () => {
    const base = {
      motivo_aplicacao: "manutencao_corretiva", espessura_mm: 50, quantidade_t: 25, temperatura_c: null, observacao: null,
      lote_id: null, usina_id: null, trecho_id: TRECHO_ID, criado_em: "2026-07-29T10:00:00Z", lote_usinagem: null, usina: null,
      data_aplicacao: "2026-07-29",
    };
    supabaseMock = buildSupabase({
      aplicacao_cbuq: { data: [{ ...base, id: APLICACAO_ID, area_m2: 1000 }, { ...base, id: "a-aberta", area_m2: null }], error: null },
      trecho: {
        data: [{ id: TRECHO_ID, rodovia: "BR-116", km_inicial: 100, km_final: 100.5, sentido: "crescente", pista: "principal", faixa: "faixa_1", latitude: -23.5, longitude: -46.6 }],
        error: null,
      },
    });
    const result = await listAplicacoes(OBRA_ID, { dataInicio: null, dataFim: null, usinaId: null, motivo: null });
    expect(result.rows.map((r) => r.area_m2)).toEqual([1000, null]);
    expect(result.kpis.area_total_m2).toBe(1000);
    expect(result.kpis.aplicacoes_em_aberto).toBe(1);
    expect(result.kpis.massa_total_t).toBe(50);
  });

  it("faixa numerada: trecho sem faixa fica sem faixa (não vira Faixa 1) e o valor antigo é convertido", async () => {
    const base = {
      motivo_aplicacao: "manutencao_corretiva", espessura_mm: 50, quantidade_t: 25, temperatura_c: null, observacao: null,
      lote_id: null, usina_id: null, criado_em: "2026-07-29T10:00:00Z", lote_usinagem: null, usina: null,
      data_aplicacao: "2026-07-29", area_m2: 1000,
    };
    const trecho = { rodovia: "BR-999", km_inicial: 100, km_final: 100.5, sentido: "crescente", pista: "principal", latitude: -23.5, longitude: -46.6 };
    supabaseMock = buildSupabase({
      aplicacao_cbuq: {
        data: [
          { ...base, id: "a-1", trecho_id: "t-sem" },
          { ...base, id: "a-2", trecho_id: "t-antigo" },
          { ...base, id: "a-3", trecho_id: "t-novo" },
        ],
        error: null,
      },
      trecho: {
        data: [
          { ...trecho, id: "t-sem", faixa: null },
          { ...trecho, id: "t-antigo", faixa: "faixa_b" },
          { ...trecho, id: "t-novo", faixa: "faixa_3" },
        ],
        error: null,
      },
    });
    const result = await listAplicacoes(OBRA_ID, { dataInicio: null, dataFim: null, usinaId: null, motivo: null });
    expect(result.rows.map((r) => r.faixa)).toEqual([null, "faixa_2", "faixa_3"]);
  });

  it("filtra aplicacoes cujo trecho não está no Map (defesa)", async () => {
    supabaseMock = buildSupabase({
      aplicacao_cbuq: {
        data: [
          {
            id: APLICACAO_ID,
            data_aplicacao: "2026-07-29",
            motivo_aplicacao: "manutencao_corretiva",
            espessura_mm: 50,
            area_m2: 1000,
            quantidade_t: 25,
            temperatura_c: null,
            observacao: null,
            lote_id: null,
            usina_id: null,
            trecho_id: "trecho-inexistente",
            criado_em: "2026-07-29T10:00:00Z",
          },
        ],
        error: null,
      },
      trecho: { data: [], error: null }, // trecho vazio — join falha
    });
    const result = await listAplicacoes(OBRA_ID, {
      dataInicio: null,
      dataFim: null,
      usinaId: null,
      motivo: null,
    });
    expect(result.rows).toEqual([]);
  });
});

// ============================================================================
// listAplicacoesGeoJson
// ============================================================================

describe("listAplicacoesGeoJson", () => {
  it("retorna FeatureCollection vazia em erro", async () => {
    supabaseMock = buildSupabase({
      aplicacao_cbuq: { data: null, error: { message: "any" } },
    });
    const result = await listAplicacoesGeoJson(OBRA_ID, {
      dataInicio: null,
      dataFim: null,
      usinaId: null,
      motivo: null,
    });
    expect(result.type).toBe("FeatureCollection");
    expect(result.features).toEqual([]);
  });

  it("constrói feature Point com [lng, lat] e properties.espessura_mm", async () => {
    supabaseMock = buildSupabase({
      aplicacao_cbuq: {
        data: [
          {
            id: APLICACAO_ID,
            data_aplicacao: "2026-07-29",
            motivo_aplicacao: "manutencao_corretiva",
            espessura_mm: 50,
            area_m2: 1000,
            quantidade_t: 25,
            trecho_id: TRECHO_ID,
            lote_usinagem: null,
            trecho: {
              id: TRECHO_ID,
              latitude: -23.5,
              longitude: -46.6,
              rodovia: "BR-116",
              km_inicial: 100,
              km_final: 100.5,
              sentido: "crescente",
              pista: "principal",
              faixa: "faixa_1",
            },
          },
        ],
        error: null,
      },
    });
    const result = await listAplicacoesGeoJson(OBRA_ID, {
      dataInicio: null,
      dataFim: null,
      usinaId: null,
      motivo: null,
    });
    expect(result.features).toHaveLength(1);
    const f = result.features[0];
    expect(f.geometry.coordinates).toEqual([-46.6, -23.5]); // [lng, lat]
    expect(f.properties?.espessura_mm).toBe(50);
  });
});

// ============================================================================
// listUsinas
// ============================================================================

describe("listUsinas", () => {
  it("retorna [] em erro", async () => {
    supabaseMock = buildSupabase({
      usina: { data: null, error: { message: "any" } },
    });
    const result = await listUsinas(OBRA_ID);
    expect(result).toEqual([]);
  });

  it("mapeia rows para UsinaOption", async () => {
    supabaseMock = buildSupabase({
      usina: {
        data: [
          { id: USINA_ID, nome: "Usina Norte", cnpj: "12.345.678/0001-99" },
          { id: "usina-2", nome: "Usina Sul", cnpj: null },
        ],
        error: null,
      },
    });
    const result = await listUsinas(OBRA_ID);
    expect(result).toHaveLength(2);
    expect(result[0]).toEqual({
      id: USINA_ID,
      nome: "Usina Norte",
      cnpj: "12.345.678/0001-99",
    });
  });
});

// ============================================================================
// listLotesForAplicacaoSelect
// ============================================================================

describe("listLotesForAplicacaoSelect", () => {
  it("retorna [] em erro", async () => {
    supabaseMock = buildSupabase({
      lote_usinagem: { data: null, error: { message: "any" } },
    });
    const result = await listLotesForAplicacaoSelect(OBRA_ID);
    expect(result).toEqual([]);
  });

  it("mapeia lotes para opções", async () => {
    supabaseMock = buildSupabase({
      lote_usinagem: {
        data: [{ id: LOTE_ID, ticket: "LT-2026-001", data_usinagem: "2026-07-29" }],
        error: null,
      },
    });
    const result = await listLotesForAplicacaoSelect(OBRA_ID);
    expect(result).toHaveLength(1);
    expect(result[0].ticket).toBe("LT-2026-001");
  });
});

// ============================================================================
// listPeriodosMedicao
// ============================================================================

describe("listPeriodosMedicao", () => {
  it("retorna [] em erro", async () => {
    supabaseMock = buildSupabase({
      periodo_medicao: { data: null, error: { message: "any" } },
    });
    const result = await listPeriodosMedicao(OBRA_ID);
    expect(result).toEqual([]);
  });

  it("faz join empreiteira + count de etapas client-side", async () => {
    supabaseMock = buildSupabase({
      periodo_medicao: {
        data: [
          {
            id: PERIODO_ID,
            mes_referencia: "2026-07-01",
            numero: 5,
            status: "aberto",
            aberto_em: "2026-07-01T00:00:00Z",
            fechado_em: null,
            valor_acumulado: null,
            empreiteira_id: EMPREITEIRA_ID,
            criado_em: "2026-07-01T10:00:00Z",
            empreiteira: { id: EMPREITEIRA_ID, nome: "Construtora X" },
          },
        ],
        error: null,
      },
      producao_etapa: {
        data: [
          { periodo_medicao_id: PERIODO_ID },
          { periodo_medicao_id: PERIODO_ID },
        ],
        error: null,
      },
    });
    const result = await listPeriodosMedicao(OBRA_ID);
    expect(result).toHaveLength(1);
    expect(result[0].empreiteira_nome).toBe("Construtora X");
    expect(result[0].qtd_etapas).toBe(2);
    expect(result[0].status).toBe("aberto");
  });
});

// ============================================================================
// getPeriodoMedicao
// ============================================================================

describe("getPeriodoMedicao", () => {
  it("retorna null quando periodo não existe (RLS bloqueou)", async () => {
    supabaseMock = buildSupabase({
      periodo_medicao: { data: null, error: null },
      producao_etapa: { data: null, error: null },
    });
    const result = await getPeriodoMedicao(PERIODO_ID, OBRA_ID);
    expect(result).toBeNull();
  });

  it("retorna periodo detalhado com count", async () => {
    supabaseMock = buildSupabase({
      periodo_medicao: {
        data: {
          id: PERIODO_ID,
          mes_referencia: "2026-07-01",
          numero: 5,
          status: "aberto",
          aberto_em: "2026-07-01T00:00:00Z",
          fechado_em: null,
          valor_acumulado: null,
          empreiteira_id: EMPREITEIRA_ID,
          criado_em: "2026-07-01T10:00:00Z",
          atualizado_em: "2026-07-15T10:00:00Z",
          empreiteira: { id: EMPREITEIRA_ID, nome: "Construtora X" },
        },
        error: null,
      },
      producao_etapa: { data: null, error: null },
    });
    const result = await getPeriodoMedicao(PERIODO_ID, OBRA_ID);
    expect(result).not.toBeNull();
    expect(result?.id).toBe(PERIODO_ID);
    expect(result?.atualizado_em).toBe("2026-07-15T10:00:00Z");
  });
});

// ============================================================================
// listProducaoByPeriodo
// ============================================================================

describe("listProducaoByPeriodo", () => {
  it("retorna { rows: [], kpis: ZERO } em erro", async () => {
    supabaseMock = buildSupabase({
      producao_etapa: { data: null, error: { message: "any" } },
    });
    const result = await listProducaoByPeriodo(PERIODO_ID, OBRA_ID);
    expect(result.rows).toEqual([]);
    expect(result.kpis.total_etapas).toBe(0);
  });

  it("faixa numerada: trecho sem faixa fica sem faixa; valor antigo é convertido", async () => {
    const etapa = {
      periodo_medicao_id: PERIODO_ID, empreiteira_id: EMPREITEIRA_ID, etapa_servico: "base_pavimentacao",
      etapa_outro_descricao: null, quantidade: 500, unidade: "m3", valor_unitario: null, criado_em: "2026-07-15T10:00:00Z",
      empreiteira: { id: EMPREITEIRA_ID, nome: "Construtora X" },
    };
    const trecho = { rodovia: "BR-999", km_inicial: 100, km_final: 100.5, sentido: "crescente", pista: "principal", latitude: -23.5, longitude: -46.6 };
    supabaseMock = buildSupabase({
      producao_etapa: {
        data: [{ ...etapa, id: "pe-1", trecho_id: "t-sem" }, { ...etapa, id: "pe-2", trecho_id: "t-antigo" }],
        error: null,
      },
      trecho: { data: [{ ...trecho, id: "t-sem", faixa: null }, { ...trecho, id: "t-antigo", faixa: "faixa_c" }], error: null },
    });
    const result = await listProducaoByPeriodo(PERIODO_ID, OBRA_ID);
    expect(result.rows.map((r) => r.faixa)).toEqual([null, "faixa_3"]);
  });

  it("faz join e agrega quantidade_total por unidade", async () => {
    supabaseMock = buildSupabase({
      producao_etapa: {
        data: [
          {
            id: "pe-1",
            periodo_medicao_id: PERIODO_ID,
            trecho_id: TRECHO_ID,
            empreiteira_id: EMPREITEIRA_ID,
            etapa_servico: "base_pavimentacao",
            etapa_outro_descricao: null,
            quantidade: 500,
            unidade: "m3",
            criado_em: "2026-07-15T10:00:00Z",
            empreiteira: { id: EMPREITEIRA_ID, nome: "Construtora X" },
          },
          {
            id: "pe-2",
            periodo_medicao_id: PERIODO_ID,
            trecho_id: TRECHO_ID,
            empreiteira_id: EMPREITEIRA_ID,
            etapa_servico: "capa_asfaltica",
            etapa_outro_descricao: null,
            quantidade: 200,
            unidade: "m2",
            criado_em: "2026-07-16T10:00:00Z",
            empreiteira: { id: EMPREITEIRA_ID, nome: "Construtora X" },
          },
        ],
        error: null,
      },
      vw_producao_valor: {
        data: [{ id: "pe-2", obra_id: OBRA_ID, periodo_id: PERIODO_ID, valor_unitario: 50 }],
        error: null,
      },
      trecho: {
        data: [
          {
            id: TRECHO_ID,
            rodovia: "BR-116",
            km_inicial: 100,
            km_final: 100.5,
            sentido: "crescente",
            pista: "principal",
            faixa: "faixa_1",
            latitude: -23.5,
            longitude: -46.6,
          },
        ],
        error: null,
      },
    });
    // 0271: o valor unitário vem da view, só para quem vê valor (3º argumento).
    const result = await listProducaoByPeriodo(PERIODO_ID, OBRA_ID, true);
    expect(result.rows).toHaveLength(2);
    expect(result.kpis.total_etapas).toBe(2);
    expect(result.kpis.quantidade_total.m3).toBe(500);
    expect(result.kpis.quantidade_total.m2).toBe(200);
    expect(result.kpis.valor_total).toBe(10000); // 200 * 50
  });
});

// ============================================================================
// listEmpreiteirasForProducaoSelect
// ============================================================================

describe("listEmpreiteirasForProducaoSelect", () => {
  it("retorna [] em erro", async () => {
    supabaseMock = buildSupabase({
      obra_empreiteira: { data: null, error: { message: "any" } },
    });
    const result = await listEmpreiteirasForProducaoSelect(OBRA_ID);
    expect(result).toEqual([]);
  });

  it("desempacota nested empreiteira e ordena por nome", async () => {
    supabaseMock = buildSupabase({
      obra_empreiteira: {
        data: [
          {
            empreiteira_id: EMPREITEIRA_ID,
            empreiteira: { id: EMPREITEIRA_ID, nome: "Z Constructions" },
          },
          {
            empreiteira_id: "emp-2",
            empreiteira: { id: "emp-2", nome: "A Obras" },
          },
        ],
        error: null,
      },
    });
    const result = await listEmpreiteirasForProducaoSelect(OBRA_ID);
    expect(result).toHaveLength(2);
    expect(result[0].nome).toBe("A Obras"); // ordenado localeCompare pt-BR
  });
});

// ============================================================================
// createAplicacao — 2 inserts sequenciais
// ============================================================================

// 0199 (DECISÃO-231): `createAplicacao` grava pela função do banco `fn_sync_aplicacao_cbuq` (trecho + aplicação numa só
// transação, idempotente). Os testes de 2 inserts soltos e de "tenant não resolvível" mudaram de propósito: não há mais
// insert solto nem busca de tenant no TS (o banco usa o JWT). O resto do contrato segue: devolve id ou frase em português.
describe("createAplicacao", () => {
  it("grava com sucesso e devolve o id da aplicação", async () => {
    supabaseMock = buildSupabase({
      __rpc_aplicacao: { data: { inserted: true }, error: null },
    });
    const result = await createAplicacao(OBRA_ID, trechoPayload, aplicacaoPayload, APLICACAO_ID);
    expect(result.id).toBe(APLICACAO_ID);
    expect(result.error).toBeUndefined();
  });

  it("retorna error quando a gravação falha (a transação desfaz o trecho junto: sem trecho órfão)", async () => {
    supabaseMock = buildSupabase({
      __rpc_aplicacao: { data: null, error: { message: "violates check constraint" } },
    });
    const result = await createAplicacao(OBRA_ID, trechoPayload, aplicacaoPayload);
    expect(result.error).toBeTruthy();
    expect(result.id).toBeUndefined();
  });

  it("traduz RLS violation para mensagem amigável pt-BR", async () => {
    supabaseMock = buildSupabase({
      __rpc_aplicacao: { data: null, error: { message: "violates row-level security policy" } },
    });
    const result = await createAplicacao(OBRA_ID, trechoPayload, aplicacaoPayload);
    expect(result.error).toContain("Acesso negado");
  });
});

// ============================================================================
// createProducaoEtapa — gate periodo.status='aberto'
// ============================================================================

describe("createProducaoEtapa", () => {
  it("retorna error quando periodo não encontrado", async () => {
    supabaseMock = buildSupabase({
      app_user: { data: { tenant_id: TENANT_ID }, error: null },
      periodo_medicao: { data: null, error: null },
    });
    const result = await createProducaoEtapa(
      OBRA_ID,
      trechoPayload,
      producaoPayload
    );
    expect(result.error).toContain("Período de medição não encontrado");
  });

  it("retorna error quando periodo.status !== 'aberto' (gate)", async () => {
    supabaseMock = buildSupabase({
      app_user: { data: { tenant_id: TENANT_ID }, error: null },
      periodo_medicao: {
        data: { id: PERIODO_ID, status: "fechado" },
        error: null,
      },
    });
    const result = await createProducaoEtapa(
      OBRA_ID,
      trechoPayload,
      producaoPayload
    );
    expect(result.error).toContain("fechado");
    expect(result.error).toContain("abertos");
  });

  it("faz 2 inserts sequenciais quando periodo aberto", async () => {
    supabaseMock = buildSupabase({
      app_user: { data: { tenant_id: TENANT_ID }, error: null },
      periodo_medicao: {
        data: { id: PERIODO_ID, status: "aberto" },
        error: null,
      },
      trecho: { data: { id: TRECHO_ID }, error: null },
      producao_etapa: { data: { id: "producao-1" }, error: null },
    });
    const result = await createProducaoEtapa(
      OBRA_ID,
      trechoPayload,
      producaoPayload
    );
    expect(result.id).toBe("producao-1");
    expect(result.error).toBeUndefined();
  });

  it("rejeita periodo status='em_fechamento' com mensagem específica", async () => {
    supabaseMock = buildSupabase({
      app_user: { data: { tenant_id: TENANT_ID }, error: null },
      periodo_medicao: {
        data: { id: PERIODO_ID, status: "em_fechamento" },
        error: null,
      },
    });
    const result = await createProducaoEtapa(
      OBRA_ID,
      trechoPayload,
      producaoPayload
    );
    expect(result.error).toContain("em_fechamento");
  });

  it("rejeita periodo status='cancelado'", async () => {
    supabaseMock = buildSupabase({
      app_user: { data: { tenant_id: TENANT_ID }, error: null },
      periodo_medicao: {
        data: { id: PERIODO_ID, status: "cancelado" },
        error: null,
      },
    });
    const result = await createProducaoEtapa(
      OBRA_ID,
      trechoPayload,
      producaoPayload
    );
    expect(result.error).toContain("cancelado");
  });

  it("traduz unique constraint para mensagem de duplicata", async () => {
    supabaseMock = buildSupabase({
      app_user: { data: { tenant_id: TENANT_ID }, error: null },
      periodo_medicao: {
        data: { id: PERIODO_ID, status: "aberto" },
        error: null,
      },
      trecho: { data: { id: TRECHO_ID }, error: null },
      producao_etapa: {
        data: null,
        error: { message: "violates unique constraint" },
      },
    });
    const result = await createProducaoEtapa(
      OBRA_ID,
      trechoPayload,
      producaoPayload
    );
    expect(result.error).toContain("Já existe");
  });
});

// ============================================================================
// createPeriodoMedicao (T-29.D) — abertura de novo período
// ============================================================================

describe("createPeriodoMedicao", () => {
  it("insere com numero sequencial e retorna id", async () => {
    supabaseMock = buildSupabase({
      app_user: { data: { tenant_id: TENANT_ID }, error: null },
      periodo_medicao: { data: { id: "periodo-novo" }, error: null },
    });
    const result = await createPeriodoMedicao(
      OBRA_ID,
      EMPREITEIRA_ID,
      "2026-07-01"
    );
    expect(result.id).toBe("periodo-novo");
    expect(result.error).toBeUndefined();
  });

  it("retorna erro quando tenant não é resolvido", async () => {
    supabaseMock = buildSupabase({
      app_user: { data: null, error: null },
    });
    const result = await createPeriodoMedicao(
      OBRA_ID,
      EMPREITEIRA_ID,
      "2026-07-01"
    );
    expect(result.error).toMatch(/sessão/);
  });

  /**
   * `createPeriodoMedicao` faz 2 chamadas a `.from("periodo_medicao")`
   * (count sequencial + insert) — `buildSupabase` é table-keyed (1 resultado
   * por tabela), então essas 2 chamadas precisam de resultados DIFERENTES
   * (count ok, insert com erro). Monta o mock manualmente para diferenciar.
   */
  function buildCountOkInsertFails(insertError: { code?: string; message: string }) {
    return {
      from: (table: string) => {
        if (table === "app_user") {
          return {
            select: () => ({
              eq: () => ({
                maybeSingle: () =>
                  Promise.resolve({ data: { tenant_id: TENANT_ID }, error: null }),
              }),
            }),
          };
        }
        if (table === "periodo_medicao") {
          return {
            select: () => ({
              eq: () => ({ eq: () => Promise.resolve({ count: 3, error: null }) }),
            }),
            insert: () => ({
              select: () => ({
                single: () =>
                  Promise.resolve({ data: null, error: insertError }),
              }),
            }),
          };
        }
        throw new Error(`tabela inesperada: ${table}`);
      },
    };
  }

  it("traduz unique constraint (23505) em mensagem de período duplicado", async () => {
    supabaseMock = buildCountOkInsertFails({
      code: "23505",
      message: "duplicate key",
    }) as unknown as typeof supabaseMock;
    const result = await createPeriodoMedicao(
      OBRA_ID,
      EMPREITEIRA_ID,
      "2026-07-01"
    );
    expect(result.error).toContain("Já existe um período aberto");
  });

  it("traduz erro de RLS em mensagem de acesso negado", async () => {
    supabaseMock = buildCountOkInsertFails({
      message: "violates row-level security policy",
    }) as unknown as typeof supabaseMock;
    const result = await createPeriodoMedicao(
      OBRA_ID,
      EMPREITEIRA_ID,
      "2026-07-01"
    );
    expect(result.error).toContain("Acesso negado");
  });
});
