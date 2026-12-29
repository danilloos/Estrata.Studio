import { describe, it, expect, vi, beforeEach } from "vitest";

// Builder table-aware com fila por tabela — a mesma tabela pode ser chamada
// mais de uma vez (com forma diferente) dentro da mesma função sob teste
// (ex.: getHomeKpis lê `lote_usinagem` como rows E como count).
type QueryResult = { data?: unknown; error?: unknown; count?: number | null };
interface Chain extends QueryResult {
  select: (cols?: unknown, opts?: unknown) => Chain;
  eq: () => Chain;
  gte: () => Chain;
  lt: () => Chain;
  is: () => Chain;
  or: () => Chain;
}

// T-250 fatia 4a: lotes pelo escopo da obra (filtroLotesDaObra), testado em lib/lote.
vi.mock("@/lib/lote/escopo", () => ({
  filtroLotesDaObra: async () => "obra_id.eq.x",
  volumeNaObra: async (_s: unknown, _o: string, lotes: unknown[]) => lotes,
}));

function makeChain(result: QueryResult): Chain {
  const chain: Chain = {
    data: result.data ?? null,
    error: result.error ?? null,
    count: result.count ?? null,
    select: () => makeChain(result),
    eq: () => makeChain(result),
    or: () => makeChain(result),
    gte: () => makeChain(result),
    lt: () => makeChain(result),
    is: () => makeChain(result),
  };
  return chain;
}

let queue: Record<string, QueryResult[]> = {};
let counters: Record<string, number> = {};

function buildSupabase() {
  return {
    from: (table: string) => {
      const idx = counters[table] ?? 0;
      counters[table] = idx + 1;
      const list = queue[table] ?? [];
      const result = list[idx] ?? list[list.length - 1] ?? { data: null, error: null, count: null };
      return makeChain(result);
    },
  };
}

vi.mock("@/lib/supabase-server", () => ({
  createServerClient: async () => buildSupabase(),
}));

vi.mock("@/lib/logger", () => ({
  logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn() },
}));

const listPendenciasMock = vi.fn();
const listPilhasMock = vi.fn();

vi.mock("@/lib/pendencia/queries", () => ({
  listPendencias: (obraId: string, opts?: { page?: number }) => listPendenciasMock(obraId, opts),
}));

vi.mock("@/lib/pilha/queries", () => ({
  listPilhas: (obraId: string) => listPilhasMock(obraId),
}));

const listSegmentosByObraMock = vi.fn();

vi.mock("@/lib/segmento/queries", () => ({
  listSegmentosByObra: (obraId: string) => listSegmentosByObraMock(obraId),
}));

import { getHomeAlertas, getHomeCadeia, getHomeKpis, getHomeTrechos } from "../queries";

const OBRA_ID = "44444444-4444-4444-4444-444444444444";

describe("getHomeKpis", () => {
  beforeEach(() => {
    queue = {};
    counters = {};
  });

  // Ordem de chamada em getHomeKpis (T-101): lote_usinagem é lido 3x
  // (mês atual, mês anterior, count de bloqueados) e vw_kpi_taxa_nc 2x
  // (mês atual, mês anterior) — o mock de fila consome por índice, então
  // a ordem dos itens no array IMPORTA e precisa bater com queries.ts.
  it("soma quantidade_usinada_t e calcula média de teor_rap_aferido dos lotes do mês", async () => {
    queue = {
      lote_usinagem: [
        { data: [{ quantidade_usinada_t: 100, teor_rap_aferido: 20 }, { quantidade_usinada_t: 50, teor_rap_aferido: null }] },
        { data: [] },
        { count: 2 },
      ],
      vw_kpi_taxa_nc: [{ data: [{ nc_count: 1, avaliados: 20 }] }, { data: [] }],
    };

    const kpis = await getHomeKpis(OBRA_ID);
    expect(kpis.volumeCapMesT).toBe(150);
    expect(kpis.rapMedioPct).toBe(20);
    expect(kpis.lotesBloqueados).toBe(2);
    expect(kpis.taxaNcPct).toBe(5);
  });

  it("retorna rapMedioPct null quando nenhum lote do mês tem teor aferido", async () => {
    queue = {
      lote_usinagem: [{ data: [{ quantidade_usinada_t: 30, teor_rap_aferido: null }] }, { data: [] }, { count: 0 }],
      vw_kpi_taxa_nc: [{ data: [] }, { data: [] }],
    };
    const kpis = await getHomeKpis(OBRA_ID);
    expect(kpis.rapMedioPct).toBeNull();
    expect(kpis.taxaNcPct).toBeNull();
  });

  it("retorna zero-safe em erro (nunca lança)", async () => {
    queue = {
      lote_usinagem: [
        { data: null, error: { message: "boom" } },
        { data: null, error: { message: "boom" } },
        { count: null, error: { message: "boom" } },
      ],
      vw_kpi_taxa_nc: [{ data: null, error: { message: "boom" } }, { data: null, error: { message: "boom" } }],
    };
    const kpis = await getHomeKpis(OBRA_ID);
    expect(kpis.volumeCapMesT).toBe(0);
    expect(kpis.lotesBloqueados).toBe(0);
    expect(kpis.taxaNcPct).toBeNull();
    expect(kpis.tendenciaVolumeCap).toBeUndefined();
  });

  // --------------------------------------------------------------------
  // T-101 — tendência vs mês anterior
  // --------------------------------------------------------------------

  it("calcula tendencia de alta pro volume produzido (mês atual > anterior)", async () => {
    queue = {
      lote_usinagem: [
        { data: [{ quantidade_usinada_t: 150, teor_rap_aferido: 20 }] },
        { data: [{ quantidade_usinada_t: 100, teor_rap_aferido: 15 }] },
        { count: 0 },
      ],
      vw_kpi_taxa_nc: [{ data: [{ nc_count: 1, avaliados: 20 }] }, { data: [{ nc_count: 1, avaliados: 20 }] }],
    };
    const kpis = await getHomeKpis(OBRA_ID);
    expect(kpis.tendenciaVolumeCap).toMatchObject({ direcao: "up", delta: "+50%" });
    expect(kpis.tendenciaRap).toMatchObject({ direcao: "up" });
  });

  it("campo: sem acesso a relatórios, a taxa de NC nem é consultada", async () => {
    queue = {
      lote_usinagem: [{ data: [{ quantidade_usinada_t: 100, teor_rap_aferido: 20 }] }, { data: [] }, { count: 1 }],
      vw_kpi_taxa_nc: [{ data: [{ nc_count: 1, avaliados: 20 }] }, { data: [] }],
    };
    const kpis = await getHomeKpis(OBRA_ID, false);
    expect(counters["vw_kpi_taxa_nc"]).toBeUndefined();
    expect(kpis.semTaxaNc).toBe(true);
    expect(kpis.taxaNcPct).toBeNull();
    expect(kpis.tendenciaNc).toBeUndefined();
    expect(kpis.volumeCapMesT).toBe(100);
    expect(kpis.lotesBloqueados).toBe(1);
  });

  it("quem vê relatórios: a taxa de NC é consultada e não leva a marca semTaxaNc", async () => {
    queue = {
      lote_usinagem: [{ data: [] }, { data: [] }, { count: 0 }],
      vw_kpi_taxa_nc: [{ data: [{ nc_count: 1, avaliados: 20 }] }, { data: [] }],
    };
    const kpis = await getHomeKpis(OBRA_ID, true);
    expect(counters["vw_kpi_taxa_nc"]).toBe(2);
    expect(kpis.semTaxaNc).toBeUndefined();
    expect(kpis.taxaNcPct).toBe(5);
  });

  it("sem lotes no mês anterior (base zero, atual > 0) → tendencia undefined, não +Infinity%", async () => {
    queue = {
      lote_usinagem: [{ data: [{ quantidade_usinada_t: 100, teor_rap_aferido: 20 }] }, { data: [] }, { count: 0 }],
      vw_kpi_taxa_nc: [{ data: [] }, { data: [] }],
    };
    const kpis = await getHomeKpis(OBRA_ID);
    expect(kpis.tendenciaVolumeCap).toBeUndefined();
  });

  it("mês anterior sem fichas avaliadas (taxaNc anterior null) → tendenciaNc undefined", async () => {
    queue = {
      lote_usinagem: [{ data: [] }, { data: [] }, { count: 0 }],
      vw_kpi_taxa_nc: [{ data: [{ nc_count: 1, avaliados: 10 }] }, { data: [] }],
    };
    const kpis = await getHomeKpis(OBRA_ID);
    expect(kpis.taxaNcPct).toBe(10);
    expect(kpis.tendenciaNc).toBeUndefined();
  });
});

describe("getHomeCadeia", () => {
  beforeEach(() => {
    queue = {};
    counters = {};
  });

  it("monta as 5 etapas com contagens reais", async () => {
    queue = {
      nota_fiscal: [{ count: 8 }],
      lote_usinagem: [{ data: [{ id: "l1", dosagem_id: "d1" }, { id: "l2", dosagem_id: "d1" }, { id: "l3", dosagem_id: "d2" }] }],
      aplicacao_cbuq: [{ count: 3 }],
      vw_kpi_taxa_nc: [{ data: [{ nc_count: 2, avaliados: 100 }] }],
    };

    const cadeia = await getHomeCadeia(OBRA_ID);
    expect(cadeia).toHaveLength(5);
    expect(cadeia[0]).toMatchObject({ label: "NF-e Ligante", sub: "8 ativas" });
    expect(cadeia[1]).toMatchObject({ label: "Dosagem", sub: "2 projeto(s)" });
    expect(cadeia[2]).toMatchObject({ label: "Usinagem", sub: "3 lote(s)/mês" });
    expect(cadeia[3]).toMatchObject({ label: "Aplicação", sub: "3 lançamento(s)/mês" });
    expect(cadeia[4]).toMatchObject({ label: "Ensaios", sub: "98.0% conforme" });
  });

  it("campo (sem relatórios): sem as etapas de nota e de ensaio, e sem consultar nenhuma das duas", async () => {
    queue = {
      nota_fiscal: [{ count: 8 }],
      lote_usinagem: [{ data: [{ id: "l1", dosagem_id: "d1" }] }],
      aplicacao_cbuq: [{ count: 3 }],
      vw_kpi_taxa_nc: [{ data: [{ nc_count: 2, avaliados: 100 }] }],
    };
    const cadeia = await getHomeCadeia(OBRA_ID, false);
    expect(counters.vw_kpi_taxa_nc ?? 0).toBe(0);
    expect(counters.nota_fiscal ?? 0).toBe(0);
    expect(cadeia.map((e) => e.label)).toEqual(["Dosagem", "Usinagem", "Aplicação"]);
    expect(JSON.stringify(cadeia)).not.toMatch(/Ensaios|conforme|fichas/);
    // A última etapa não leva seta para uma etapa que não existe.
    expect(cadeia[cadeia.length - 1].hasArrow).toBe(false);
  });

  it("com relatórios: segue com as 5 etapas e consulta a taxa de NC (uma vez)", async () => {
    queue = {
      nota_fiscal: [{ count: 0 }],
      lote_usinagem: [{ data: [] }],
      aplicacao_cbuq: [{ count: 0 }],
      vw_kpi_taxa_nc: [{ data: [] }],
    };
    const cadeia = await getHomeCadeia(OBRA_ID, true);
    expect(cadeia).toHaveLength(5);
    expect(counters.vw_kpi_taxa_nc).toBe(1);
  });

  it("mostra 'sem fichas avaliadas' quando não há dado de NC", async () => {
    queue = {
      nota_fiscal: [{ count: 0 }],
      lote_usinagem: [{ data: [] }],
      aplicacao_cbuq: [{ count: 0 }],
      vw_kpi_taxa_nc: [{ data: [] }],
    };
    const cadeia = await getHomeCadeia(OBRA_ID);
    expect(cadeia[4].sub).toBe("sem fichas avaliadas");
  });
});

describe("getHomeAlertas", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("georreferencia pendências de origem pilha via listPilhas", async () => {
    listPendenciasMock.mockResolvedValue({
      rows: [
        { id: "p1", origem_tipo: "pilha", titulo: "Pilha 03", motivo: "contaminação", badge_status: "atencao", href: "/pendencias", criado_em: "2026-08-26" },
        { id: "l1", origem_tipo: "lote", titulo: "Lote X", motivo: "bloqueado", badge_status: "bloqueado", href: "/lotes", criado_em: "2026-08-26" },
      ],
      counts: { nfe: 0, lote: 1, pilha: 1, ensaio: 0, amarracao: 0, amostragem: 0, aplicacao: 0, total: 2 },
    });
    listPilhasMock.mockResolvedValue([
      { id: "p1", nome: "Pilha 03", status: "atencao", rodovia: null, km: null, municipio: null, volume_m3: null, massa_t: null, contaminacao: null, latitude: -23.5, longitude: -46.6, atualizado_em: "2026-08-26" },
    ]);

    const alertas = await getHomeAlertas(OBRA_ID);
    expect(alertas).toHaveLength(2);
    expect(alertas[0]).toMatchObject({ id: "p1", latitude: -23.5, longitude: -46.6, tone: "warning" });
    expect(alertas[1]).toMatchObject({ id: "l1", latitude: null, longitude: null, tone: "danger" });
  });

  it("limita a 8 alertas mesmo com mais pendências", async () => {
    const rows = Array.from({ length: 12 }, (_, i) => ({
      id: `p${i}`,
      origem_tipo: "nfe" as const,
      titulo: `NF ${i}`,
      motivo: "pendente",
      badge_status: "pendente" as const,
      href: "/nfe",
      criado_em: "2026-08-26",
    }));
    listPendenciasMock.mockResolvedValue({ rows, counts: { nfe: 12, lote: 0, pilha: 0, ensaio: 0, amarracao: 0, amostragem: 0, aplicacao: 0, total: 12 } });
    listPilhasMock.mockResolvedValue([]);

    const alertas = await getHomeAlertas(OBRA_ID);
    expect(alertas).toHaveLength(8);
  });

  // T-112 — bounded fetch: getHomeAlertas não pode mais varrer full-table.
  it("chama listPendencias com { page: 0 } (bounded fetch)", async () => {
    listPendenciasMock.mockResolvedValue({
      rows: [],
      counts: { nfe: 0, lote: 0, pilha: 0, ensaio: 0, amarracao: 0, amostragem: 0, aplicacao: 0, total: 0 },
    });
    listPilhasMock.mockResolvedValue([]);

    await getHomeAlertas(OBRA_ID);
    expect(listPendenciasMock).toHaveBeenCalledWith(OBRA_ID, { page: 0 });
  });
});

describe("getHomeTrechos", () => {
  beforeEach(() => {
    queue = {};
    counters = {};
    vi.clearAllMocks();
  });

  it("agrupa segmentos por trecho_id", async () => {
    queue = {
      trecho: [
        {
          data: [
            { id: "t1", rodovia: "BR-116", tipo: "linear", km_inicial: 100, km_final: 110, latitude: -23.5, longitude: -46.6 },
            { id: "t2", rodovia: "SP-150", tipo: "pontual", km_inicial: 50, km_final: null, latitude: -23.6, longitude: -46.7 },
          ],
        },
      ],
    };
    listSegmentosByObraMock.mockResolvedValue([
      { id: "s1", trecho_id: "t1", ordem: 1, km_ref_inicial: "100+000", km_num_inicial: 100, km_ref_final: "101+000", km_num_final: 101, tipo_pista: "dupla", previsao_duplicacao: false, marginal_sul_existe: true, marginal_norte_existe: false, previsao_marginal_sul: false, previsao_marginal_norte: false, criado_em: "2026-08-26" },
      { id: "s2", trecho_id: "t1", ordem: 2, km_ref_inicial: "101+000", km_num_inicial: 101, km_ref_final: "102+000", km_num_final: 102, tipo_pista: "simples", previsao_duplicacao: true, marginal_sul_existe: false, marginal_norte_existe: false, previsao_marginal_sul: false, previsao_marginal_norte: true, criado_em: "2026-08-26" },
    ]);

    const trechos = await getHomeTrechos(OBRA_ID);
    expect(trechos).toHaveLength(2);
    expect(trechos[0].segmentos).toHaveLength(2);
    expect(trechos[0].segmentos[0]).toMatchObject({ id: "s1", tipoPista: "dupla", marginalSulExiste: true });
    expect(trechos[1].tipo).toBe("pontual");
    expect(trechos[1].segmentos).toEqual([]);
  });

  it("descarta trechos sem coordenada válida", async () => {
    queue = {
      trecho: [
        { data: [{ id: "t1", rodovia: "BR-116", tipo: "linear", km_inicial: 100, km_final: 110, latitude: null, longitude: null }] },
      ],
    };
    listSegmentosByObraMock.mockResolvedValue([]);
    const trechos = await getHomeTrechos(OBRA_ID);
    expect(trechos).toEqual([]);
  });

  it("retorna [] em erro (nunca lança)", async () => {
    queue = { trecho: [{ data: null, error: { message: "boom" } }] };
    listSegmentosByObraMock.mockResolvedValue([]);
    const trechos = await getHomeTrechos(OBRA_ID);
    expect(trechos).toEqual([]);
  });
});
