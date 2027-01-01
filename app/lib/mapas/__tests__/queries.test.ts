import { describe, it, expect, vi } from "vitest";

type QueryResult = { data: unknown; error: unknown };

/** Chain thenable — mesmo formato do supabase-js: filtros encadeiam, await resolve {data,error}. */
const eqChamados: string[] = [];

function makeChain(result: QueryResult, tabela = "?"): PromiseLike<QueryResult> & Record<string, unknown> {
  const chain: Record<string, unknown> = {
    eq: (coluna: string, valor: unknown) => {
      eqChamados.push(`${tabela}.${coluna}=${String(valor)}`);
      return makeChain(result, tabela);
    },
    not: () => makeChain(result, tabela),
    is: () => makeChain(result, tabela),
    gte: () => makeChain(result, tabela),
    order: () => makeChain(result, tabela),
    select: () => makeChain(result, tabela),
    maybeSingle: () => Promise.resolve(result),
    then: (resolve: (v: QueryResult) => void) => Promise.resolve(result).then(resolve),
  };
  return chain as PromiseLike<QueryResult> & Record<string, unknown>;
}

function buildSupabase(fromResults: Record<string, QueryResult>) {
  return {
    from: (table: string) => makeChain(fromResults[table] ?? { data: null, error: null }, table),
  };
}

let supabaseMock: ReturnType<typeof buildSupabase>;
const lerContasResumoMock = vi.fn();
const listEstoqueRapMock = vi.fn();

vi.mock("@/lib/supabase-server", () => ({
  createServerClient: async () => supabaseMock,
}));
vi.mock("@/lib/ligante_conta/resumo", () => ({
  lerContasResumo: () => lerContasResumoMock(),
}));
vi.mock("@/lib/estoque_rap/queries", () => ({
  listEstoqueRap: (...args: unknown[]) => listEstoqueRapMock(...args),
}));

import {
  getObraNc,
  listPatiosFresagemVolume,
  listUsinasEstoque,
  listUsinasProducao,
} from "../queries";

const OBRA_ID = "obra-1";

describe("getObraNc", () => {
  it("retorna null quando a obra não é encontrada", async () => {
    supabaseMock = buildSupabase({
      obra: { data: null, error: null },
      vw_kpi_taxa_nc: { data: [], error: null },
    });
    expect(await getObraNc(OBRA_ID)).toBeNull();
  });

  it("agrega nc_count/avaliados de várias FEs/meses numa taxa só (soma, não média das médias)", async () => {
    supabaseMock = buildSupabase({
      obra: { data: { id: OBRA_ID, nome: "Obra X", latitude: -23.5, longitude: -46.6 }, error: null },
      vw_kpi_taxa_nc: {
        data: [
          { nc_count: 2, avaliados: 10 },
          { nc_count: 1, avaliados: 10 },
        ],
        error: null,
      },
    });
    const nc = await getObraNc(OBRA_ID);
    // (2+1)/(10+10) = 15%, não a média simples das 2 taxas (20% e 10% = 15% coincide aqui,
    // mas o cálculo é soma/soma — o teste abaixo prova a diferença).
    expect(nc?.taxaNcPct).toBe(15);
  });

  it("pondera por volume — não é a média simples das taxas por FE", async () => {
    supabaseMock = buildSupabase({
      obra: { data: { id: OBRA_ID, nome: "Obra X", latitude: null, longitude: null }, error: null },
      vw_kpi_taxa_nc: {
        data: [
          { nc_count: 1, avaliados: 1 }, // 100%, mas só 1 ficha
          { nc_count: 0, avaliados: 99 }, // 0%, 99 fichas
        ],
        error: null,
      },
    });
    const nc = await getObraNc(OBRA_ID);
    // Média simples das taxas seria 50%; soma/soma = 1/100 = 1%.
    expect(nc?.taxaNcPct).toBe(1);
  });

  it("taxaNcPct null quando não há fichas avaliadas", async () => {
    supabaseMock = buildSupabase({
      obra: { data: { id: OBRA_ID, nome: "Obra X", latitude: null, longitude: null }, error: null },
      vw_kpi_taxa_nc: { data: [], error: null },
    });
    const nc = await getObraNc(OBRA_ID);
    expect(nc?.taxaNcPct).toBeNull();
  });

  it("campo: sem acesso a relatórios, a taxa nem é consultada; o marcador (nome e posição) continua", async () => {
    eqChamados.length = 0;
    supabaseMock = buildSupabase({
      obra: { data: { id: OBRA_ID, nome: "Obra X", latitude: -23.5, longitude: -46.6 }, error: null },
      vw_kpi_taxa_nc: { data: [{ nc_count: 3, avaliados: 10 }], error: null },
    });
    const nc = await getObraNc(OBRA_ID, false);
    expect(eqChamados.some((c) => c.startsWith("vw_kpi_taxa_nc"))).toBe(false);
    expect(nc).toMatchObject({ nome: "Obra X", latitude: -23.5, longitude: -46.6, taxaNcPct: null, semTaxa: true });
  });

  it("quem vê relatórios: consulta a taxa e não leva a marca semTaxa", async () => {
    eqChamados.length = 0;
    supabaseMock = buildSupabase({
      obra: { data: { id: OBRA_ID, nome: "Obra X", latitude: null, longitude: null }, error: null },
      vw_kpi_taxa_nc: { data: [{ nc_count: 1, avaliados: 10 }], error: null },
    });
    const nc = await getObraNc(OBRA_ID, true);
    expect(eqChamados.some((c) => c.startsWith("vw_kpi_taxa_nc"))).toBe(true);
    expect(nc?.semTaxa).toBeUndefined();
    expect(nc?.taxaNcPct).toBe(10);
  });
});

describe("listUsinasProducao", () => {
  it("soma quantidade_usinada_t por usina_id e junta com a geo da usina", async () => {
    supabaseMock = buildSupabase({
      usina: {
        data: [
          { id: "usina-1", nome: "Usina A", latitude: -23.1, longitude: -46.1 },
          { id: "usina-2", nome: "Usina B", latitude: -23.2, longitude: -46.2 },
        ],
        error: null,
      },
      lote_usinagem: {
        data: [
          { usina_id: "usina-1", quantidade_usinada_t: 100 },
          { usina_id: "usina-1", quantidade_usinada_t: 50 },
          { usina_id: "usina-2", quantidade_usinada_t: 30 },
        ],
        error: null,
      },
    });
    const rows = await listUsinasProducao(OBRA_ID);
    expect(rows).toEqual([
      { usinaId: "usina-1", nome: "Usina A", latitude: -23.1, longitude: -46.1, producaoT: 150 },
      { usinaId: "usina-2", nome: "Usina B", latitude: -23.2, longitude: -46.2, producaoT: 30 },
    ]);
  });

  it("usina sem lote no mês entra com producaoT=0 (não some do mapa)", async () => {
    supabaseMock = buildSupabase({
      usina: { data: [{ id: "usina-1", nome: "Usina A", latitude: -23.1, longitude: -46.1 }], error: null },
      lote_usinagem: { data: [], error: null },
    });
    const rows = await listUsinasProducao(OBRA_ID);
    expect(rows).toEqual([
      { usinaId: "usina-1", nome: "Usina A", latitude: -23.1, longitude: -46.1, producaoT: 0 },
    ]);
  });

  it("filtra usina sem coordenada", async () => {
    supabaseMock = buildSupabase({
      usina: {
        data: [{ id: "usina-1", nome: "Usina sem geo", latitude: null, longitude: null }],
        error: null,
      },
      lote_usinagem: { data: [], error: null },
    });
    expect(await listUsinasProducao(OBRA_ID)).toEqual([]);
  });
});

describe("T-250: usina do cliente entra pelo vínculo usina_obra", () => {
  it("listUsinasProducao filtra pelo vínculo, não por usina.obra_id", async () => {
    eqChamados.length = 0;
    supabaseMock = buildSupabase({
      usina: { data: [{ id: "u", nome: "Do cliente", latitude: -1, longitude: -2 }], error: null },
      lote_usinagem: { data: [], error: null },
    });
    const rows = await listUsinasProducao(OBRA_ID);
    expect(rows).toHaveLength(1);
    expect(eqChamados).toContain("usina.usina_obra.obra_id=obra-1");
    expect(eqChamados).not.toContain("usina.obra_id=obra-1");
  });

  it("listUsinasEstoque filtra pelo vínculo, não por usina.obra_id", async () => {
    eqChamados.length = 0;
    lerContasResumoMock.mockResolvedValueOnce([]);
    listEstoqueRapMock.mockResolvedValueOnce([]);
    supabaseMock = buildSupabase({
      usina: { data: [{ id: "u", nome: "Do cliente", latitude: -1, longitude: -2 }], error: null },
    });
    const rows = await listUsinasEstoque(OBRA_ID);
    expect(rows).toHaveLength(1);
    expect(eqChamados).toContain("usina.usina_obra.obra_id=obra-1");
    expect(eqChamados).not.toContain("usina.obra_id=obra-1");
  });
});

describe("listUsinasEstoque", () => {
  it("mostra a pior situação entre as contas de ligante da usina e mescla saldo RAP (default 0)", async () => {
    lerContasResumoMock.mockResolvedValueOnce([
      { id: "c1", usinaId: "usina-1", liganteNome: "CAP 50/70", saldoT: 100, situacao: "em_dia" },
      { id: "c2", usinaId: "usina-1", liganteNome: "Emulsão", saldoT: 5, situacao: "saldo_baixo" },
      { id: "c3", usinaId: "usina-9", liganteNome: "CAP 50/70", saldoT: -5, situacao: "divergencia" },
    ]);
    listEstoqueRapMock.mockResolvedValueOnce([]);
    supabaseMock = buildSupabase({
      usina: { data: [{ id: "usina-1", nome: "Usina A", latitude: -23.1, longitude: -46.1 }], error: null },
    });
    const rows = await listUsinasEstoque(OBRA_ID);
    expect(rows).toEqual([
      { usinaId: "usina-1", nome: "Usina A", latitude: -23.1, longitude: -46.1, ligante: "saldo_baixo", saldoRapT: 0, saldoRapEstimado: false },
    ]);
  });

  it("mescla saldo RAP por usina e mantém usina sem movimento com 0", async () => {
    lerContasResumoMock.mockResolvedValueOnce([{ id: "c1", usinaId: "usina-1", liganteNome: "CAP 50/70", saldoT: 8, situacao: "em_dia" }]);
    listEstoqueRapMock.mockResolvedValueOnce([
      { usina_id: "usina-1", usina_nome: "Usina A", saldo_t: 18.5, estimado: true },
    ]);
    supabaseMock = buildSupabase({
      usina: {
        data: [
          { id: "usina-1", nome: "Usina A", latitude: -23.1, longitude: -46.1 },
          { id: "usina-2", nome: "Usina B", latitude: null, longitude: null },
        ],
        error: null,
      },
    });
    const rows = await listUsinasEstoque(OBRA_ID);
    expect(rows).toEqual([
      { usinaId: "usina-1", nome: "Usina A", latitude: -23.1, longitude: -46.1, ligante: "em_dia", saldoRapT: 18.5, saldoRapEstimado: true },
      { usinaId: "usina-2", nome: "Usina B", latitude: null, longitude: null, ligante: "sem_conta", saldoRapT: 0, saldoRapEstimado: false },
    ]);
  });

  it("falha ao ler as contas não vira 'sem conta'", async () => {
    lerContasResumoMock.mockResolvedValueOnce(null);
    listEstoqueRapMock.mockResolvedValueOnce([]);
    supabaseMock = buildSupabase({ usina: { data: [{ id: "usina-1", nome: "Usina A", latitude: null, longitude: null }], error: null } });
    expect((await listUsinasEstoque(OBRA_ID))[0].ligante).toBe("indisponivel");
  });
});

describe("listPatiosFresagemVolume", () => {
  it("soma as toneladas por pátio, da visão que já tira as canceladas", async () => {
    supabaseMock = buildSupabase({
      estoque_pilha: {
        data: [{ id: "patio-1", nome: "Pátio A", latitude: -23.3, longitude: -46.3 }],
        error: null,
      },
      vw_rap_massa: {
        data: [
          { pilha_id: "patio-1", massa_t: 20 },
          { pilha_id: "patio-1", massa_t: 15 },
        ],
        error: null,
      },
    });
    const rows = await listPatiosFresagemVolume(OBRA_ID);
    expect(rows).toEqual([
      { patioId: "patio-1", nome: "Pátio A", latitude: -23.3, longitude: -46.3, massaT: 35 },
    ]);
  });
});
