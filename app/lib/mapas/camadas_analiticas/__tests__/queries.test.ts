import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * Queries das camadas do /mapas — ENTIDADE (T-154) e ANALÍTICAS
 * (T-155..T-157). Foco: escopo por listAccessibleObras, split de trechos por
 * obra.status, mapeamento de eventos brutos (join desembrulhado, FK explícita
 * no select), filtros de status conservadores (decisão T-102) e degradação
 * silenciosa por camada.
 */

type QueryResult = { data: unknown; error: unknown };

/** Filtros aplicados no formato "tabela.op(coluna,valores)" — trava os
 * filtros de status conservadores direto no teste. */
let filtrosChamados: string[] = [];

/** Chain thenable — mesmo formato do supabase-js: filtros encadeiam, await resolve {data,error}. */
function makeChain(tabela: string, result: QueryResult): PromiseLike<QueryResult> & Record<string, unknown> {
  const chain: Record<string, unknown> = {
    eq: registrar("eq"),
    neq: registrar("neq"),
    not: registrar("not"),
    is: registrar("is"),
    in: registrar("in"),
    // T-49: o recorte temporal passou a ser server-side — registrar gte/lte/lt
    // é o que permite travar no teste que NENHUMA camada analítica volte a
    // buscar ilimitado.
    gte: registrar("gte"),
    lte: registrar("lte"),
    lt: registrar("lt"),
    // Paginação das sondagens (T-193): ordem estável + janela por .range().
    order: registrar("order"),
    range: registrar("range"),
    select: () => makeChain(tabela, result),
    // `filas[tabela]` (quando definida) entrega uma resposta por chamada, na ordem.
    then: (resolve: (v: QueryResult) => void) =>
      Promise.resolve(filas[tabela]?.length ? filas[tabela].shift()! : result).then(resolve),
  };
  function registrar(op: string) {
    return (coluna: string, ...valores: unknown[]) => {
      const args = [coluna, ...valores.map((v) => (Array.isArray(v) ? v.join("|") : String(v)))].join(",");
      filtrosChamados.push(`${tabela}.${op}(${args})`);
      return chain;
    };
  }
  return chain as PromiseLike<QueryResult> & Record<string, unknown>;
}

let tabelasChamadas: string[] = [];
let filas: Record<string, QueryResult[]> = {};

function buildSupabase(fromResults: Record<string, QueryResult>) {
  return {
    from: (table: string) => {
      tabelasChamadas.push(table);
      return makeChain(table, fromResults[table] ?? { data: null, error: null });
    },
  };
}

let supabaseMock: ReturnType<typeof buildSupabase>;
const listAccessibleObrasMock = vi.fn();

vi.mock("@/lib/supabase-server", () => ({
  createServerClient: async () => supabaseMock,
}));
vi.mock("@/lib/auth", () => ({
  listAccessibleObras: (...args: unknown[]) => listAccessibleObrasMock(...args),
}));

import { loadCamadasAnaliticas, loadCamadasEntidade } from "../queries";
import { resolverJanela } from "../janela";

/** Janela fixa — as asserções de data abaixo dependem destes valores. */
const JANELA_TESTE = resolverJanela({ inicio: "2026-06-01", fim: "2026-09-13" });

const OBRA_A = { id: "obra-1", nome: "Obra Alpha", status: "ativo" };

beforeEach(() => {
  tabelasChamadas = [];
  filtrosChamados = [];
  filas = {};
  supabaseMock = buildSupabase({});
});

describe("loadCamadasEntidade", () => {
  it("sem obras acessíveis: camadas obra-dependentes vazias e sem query — jazidas/labs (tenant-scoped) seguem", async () => {
    listAccessibleObrasMock.mockResolvedValueOnce([]);
    supabaseMock = buildSupabase({
      jazida: {
        data: [
          { id: "jaz-1", nome_curto: "Jazida Sul", codigo: "JZ-01", municipio: "Sorocaba", uf: "SP", latitude: -23.5, longitude: -46.5 },
        ],
        error: null,
      },
      laboratorio: { data: [], error: null },
    });

    const result = await loadCamadasEntidade();

    expect(result.obras).toEqual([]);
    expect(result.trechos_ativos).toEqual([]);
    expect(result.trechos_inativos).toEqual([]);
    expect(result.usinas).toEqual([]);
    expect(result.pilhas_rap).toEqual([]);
    expect(result.jazidas).toHaveLength(1);
    expect(tabelasChamadas).not.toContain("obra");
    expect(tabelasChamadas).not.toContain("trecho");
    expect(tabelasChamadas).toContain("jazida");
    expect(tabelasChamadas).toContain("laboratorio");
  });

  it("split de trechos por obra.status — ativo vs pausado reclassifica a camada", async () => {
    listAccessibleObrasMock.mockResolvedValueOnce([{ id: OBRA_A.id }]);
    supabaseMock = buildSupabase({
      obra: { data: [], error: null },
      trecho: {
        data: [
          {
            id: "tr-ativo",
            rodovia: "SP-280",
            km_inicial: 10,
            km_final: 20,
            pista: null,
            latitude: -23.1,
            longitude: -46.1,
            obra: { status: "ativo", nome: "Obra Alpha" },
          },
          {
            id: "tr-inativo",
            rodovia: "SP-280",
            km_inicial: 30,
            km_final: 40,
            pista: null,
            latitude: -23.2,
            longitude: -46.2,
            obra: { status: "pausado", nome: "Obra Beta" },
          },
        ],
        error: null,
      },
      usina: { data: [], error: null },
      estoque_pilha: { data: [], error: null },
      jazida: { data: [], error: null },
      laboratorio: { data: [], error: null },
    });

    const result = await loadCamadasEntidade();

    expect(result.trechos_ativos.map((t) => t.id)).toEqual(["tr-ativo"]);
    expect(result.trechos_ativos[0].camada).toBe("trechos_ativos");
    expect(result.trechos_inativos.map((t) => t.id)).toEqual(["tr-inativo"]);
    expect(result.trechos_inativos[0].camada).toBe("trechos_inativos");
    // detalhe carrega o nome da obra (contexto do popup)
    expect(result.trechos_ativos[0].detalhe).toBe("Obra Alpha");
    // join pode voltar como array (padrão supabase-js) — tratado sem quebrar
  });

  it("mapeia label/detalhe/href por entidade — jazida cai no codigo sem nome_curto", async () => {
    listAccessibleObrasMock.mockResolvedValueOnce([{ id: OBRA_A.id }]);
    supabaseMock = buildSupabase({
      obra: {
        data: [
          {
            id: OBRA_A.id,
            nome: "Obra Alpha",
            status: "ativo",
            latitude: -23.0,
            longitude: -46.0,
            projeto: [{ nome: "Concessão Oeste" }],
          },
        ],
        error: null,
      },
      trecho: {
        data: [
          {
            id: "tr-1",
            rodovia: "BR-101",
            km_inicial: 100,
            km_final: 110,
            pista: null,
            latitude: -23.3,
            longitude: -46.3,
            obra: [{ status: "ativo", nome: "Obra Alpha" }],
          },
        ],
        error: null,
      },
      jazida: {
        data: [
          { id: "jaz-1", nome_curto: null, codigo: "JZ-9", municipio: null, uf: null, latitude: -1, longitude: -2 },
        ],
        error: null,
      },
      usina: {
        data: [
          { id: "us-1", nome_fantasia: "", razao_social: "Usina LTDA", municipio: "Campinas", uf: "SP", latitude: -23.4, longitude: -46.4 },
        ],
        error: null,
      },
      estoque_pilha: {
        data: [{ id: "pil-1", nome: "Pilha Norte", latitude: -23.5, longitude: -46.5, obra: [{ nome: "Obra Alpha" }] }],
        error: null,
      },
      laboratorio: {
        data: [{ id: "lab-1", nome: "Lab Central", municipio: "Santos", uf: "SP", latitude: -23.6, longitude: -46.6 }],
        error: null,
      },
    });

    const result = await loadCamadasEntidade();

    expect(result.obras[0]).toMatchObject({
      camada: "obras",
      label: "Obra Alpha",
      detalhe: "Concessão Oeste · status: ativo",
      href: null,
    });
    expect(result.trechos_ativos[0].label).toMatch(/BR-101 · km/);
    expect(result.jazidas[0]).toMatchObject({ label: "JZ-9", href: "/jazidas/jaz-1" });
    expect(result.usinas[0]).toMatchObject({ label: "Usina LTDA", detalhe: "Campinas/SP", href: "/usinas/us-1" });
    expect(result.pilhas_rap[0]).toMatchObject({ camada: "pilhas_rap", label: "Pilha Norte", detalhe: "Obra Alpha", href: null });
    expect(result.laboratorios[0]).toMatchObject({ label: "Lab Central", href: "/laboratorios/lab-1" });
  });

  it("T-250: usinas entram pelo vínculo usina_obra (usina com obra_id nulo aparece)", async () => {
    listAccessibleObrasMock.mockResolvedValueOnce([{ id: OBRA_A.id }]);
    supabaseMock = buildSupabase({
      usina: {
        data: [{ id: "us-9", nome_fantasia: "Do cliente", razao_social: null, municipio: null, uf: null, latitude: -1, longitude: -2 }],
        error: null,
      },
    });
    const result = await loadCamadasEntidade();
    expect(result.usinas.map((u) => u.id)).toEqual(["us-9"]);
    expect(filtrosChamados).toContain("usina.in(usina_obra.obra_id,obra-1)");
    expect(filtrosChamados).not.toContain("usina.in(obra_id,obra-1)");
  });

  it("erro numa query degrada só aquela camada para [] — mapa segue útil", async () => {
    listAccessibleObrasMock.mockResolvedValueOnce([{ id: OBRA_A.id }]);
    supabaseMock = buildSupabase({
      obra: { data: null, error: { message: "RLS denied" } },
      trecho: { data: null, error: { message: "timeout" } },
      jazida: { data: null, error: { message: "timeout" } },
      usina: { data: null, error: { message: "timeout" } },
      estoque_pilha: { data: null, error: { message: "timeout" } },
      laboratorio: {
        data: [{ id: "lab-1", nome: "Lab Central", municipio: null, uf: null, latitude: 1, longitude: 2 }],
        error: null,
      },
    });

    const result = await loadCamadasEntidade();

    expect(result.obras).toEqual([]);
    expect(result.trechos_ativos).toEqual([]);
    expect(result.jazidas).toEqual([]);
    expect(result.usinas).toEqual([]);
    expect(result.pilhas_rap).toEqual([]);
    expect(result.laboratorios).toHaveLength(1);
  });
});

describe("loadCamadasEntidade — sondagens (T-193)", () => {
  const furo = (id: string, extra: Record<string, unknown> = {}) => ({
    id,
    codigo: `SP-${id}`,
    tipo: "spt",
    km: 56.3,
    prof_final_m: 12.45,
    geom: { type: "Point", coordinates: [-46.5, -23.5] },
    ...extra,
  });

  it("mapeia furo: label=código, detalhe=tipo · km · prof., href, lat/lng do GeoJSON; só não excluídos", async () => {
    listAccessibleObrasMock.mockResolvedValueOnce([]);
    filas.sondagem = [
      { data: [furo("a"), furo("b", { km: null, prof_final_m: "3.5", tipo: "trado" })], error: null },
      { data: [], error: null },
    ];

    const result = await loadCamadasEntidade();

    expect(result.sondagens).toHaveLength(2);
    expect(result.sondagens[0]).toEqual({
      id: "a",
      camada: "sondagens",
      label: "SP-a",
      detalhe: "SPT (percussão) · km 56+300 · 12,45 m",
      latitude: -23.5,
      longitude: -46.5,
      href: "/sondagens/a",
    });
    expect(result.sondagens[1].detalhe).toBe("Trado · 3,50 m");
    expect(filtrosChamados).toContain("sondagem.is(excluido_em,null)");
  });

  it("pagina até a página vazia, avançando pelas linhas recebidas (500 por página)", async () => {
    listAccessibleObrasMock.mockResolvedValueOnce([]);
    // O Data API pode devolver menos que o pedido (teto de linhas): 300 e 200, depois vazia.
    filas.sondagem = [
      { data: Array.from({ length: 300 }, (_, i) => furo(`p1-${i}`)), error: null },
      { data: Array.from({ length: 200 }, (_, i) => furo(`p2-${i}`)), error: null },
      { data: [], error: null },
    ];

    const result = await loadCamadasEntidade();

    expect(result.sondagens).toHaveLength(500);
    const ranges = filtrosChamados.filter((f) => f.startsWith("sondagem.range"));
    expect(ranges).toEqual(["sondagem.range(0,499)", "sondagem.range(300,799)", "sondagem.range(500,999)"]);
  });

  it("erro numa página derruba só a camada (vazia) — as demais seguem", async () => {
    listAccessibleObrasMock.mockResolvedValueOnce([]);
    supabaseMock = buildSupabase({
      jazida: {
        data: [{ id: "jaz-1", nome_curto: "J", codigo: "J1", municipio: null, uf: null, latitude: 1, longitude: 2 }],
        error: null,
      },
    });
    filas.sondagem = [
      { data: [furo("a")], error: null },
      { data: null, error: { message: "timeout" } },
    ];

    const result = await loadCamadasEntidade();

    expect(result.sondagens).toEqual([]);
    expect(result.jazidas).toHaveLength(1);
  });

  it("sem página vazia no teto de páginas a camada falha (vazia)", async () => {
    listAccessibleObrasMock.mockResolvedValueOnce([]);
    supabaseMock = buildSupabase({ sondagem: { data: [furo("a")], error: null } });

    const result = await loadCamadasEntidade();

    expect(result.sondagens).toEqual([]);
    expect(filtrosChamados.filter((f) => f.startsWith("sondagem.range"))).toHaveLength(100);
  });

  it("furo sem geometria utilizável é ignorado", async () => {
    listAccessibleObrasMock.mockResolvedValueOnce([]);
    filas.sondagem = [{ data: [furo("a", { geom: null }), furo("b")], error: null }, { data: [], error: null }];

    const result = await loadCamadasEntidade();

    expect(result.sondagens.map((p) => p.id)).toEqual(["b"]);
  });
});

describe("loadCamadasAnaliticas", () => {
  it("sem obras acessíveis: 9 camadas vazias sem nenhuma query", async () => {
    listAccessibleObrasMock.mockResolvedValueOnce([]);

    const result = await loadCamadasAnaliticas(JANELA_TESTE);

    expect(result).toEqual({
      producao_usinas: [],
      ncs_tratamento: [],
      ncs_encerradas: [],
      ncs_canceladas: [],
      rap_patios: [],
      aplicacao_massa: [],
      nfe_usinas: [],
      producao_empreiteira: [],
      ensaios_laboratorio: [],
    });
    expect(tabelasChamadas).toEqual([]);
  });

  it("mapeia as 9 camadas: joins desembrulvados, FKs explícitas e filtros conservadores travados", async () => {
    listAccessibleObrasMock.mockResolvedValueOnce([{ id: OBRA_A.id }]);
    supabaseMock = buildSupabase({
      lote_usinagem: {
        data: [
          {
            id: "lote-1",
            usina_id: "us-1",
            quantidade_usinada_t: 123.4,
            data_usinagem: "2026-09-01",
            usina: { nome_fantasia: "Usina Alpha", razao_social: null, latitude: -23.5, longitude: -46.6 },
          },
        ],
        error: null,
      },
      tarefa: {
        data: [
          {
            id: "nc-1",
            obra_id: "obra-1",
            criado_em: "2026-09-01T10:00:00+00:00",
            // join pode voltar como array (padrão supabase-js) — desembrulhado
            etapa_nc: "analise_causa",
            obra: [{ nome: "Obra Alpha", latitude: -23.1, longitude: -46.1 }],
          },
          { id: "nc-2", obra_id: "obra-1", criado_em: "2026-09-02T10:00:00+00:00", etapa_nc: "encerrada", obra: { nome: "Obra Alpha", latitude: -23.1, longitude: -46.1 } },
          { id: "nc-3", obra_id: "obra-1", criado_em: "2026-09-03T10:00:00+00:00", etapa_nc: "cancelada", obra: { nome: "Obra Alpha", latitude: -23.1, longitude: -46.1 } },
        ],
        error: null,
      },
      vw_rap_massa: {
        data: [
          {
            id: "rap-1",
            pilha_id: "patio-1",
            data: "2026-08-20",
            massa_t: 42.5,
          },
        ],
        error: null,
      },
      estoque_pilha: { data: [{ id: "patio-1", nome: null, latitude: -23.2, longitude: -46.2 }], error: null },
      aplicacao_cbuq: {
        data: [
          {
            id: "apl-1",
            data_aplicacao: "2026-09-02",
            quantidade_t: 80,
            trecho: { latitude: -23.3, longitude: -46.3 },
          },
        ],
        error: null,
      },
      nota_fiscal: {
        data: [
          {
            id: "nf-1",
            usina_id: "us-2",
            data_nf: "2026-09-03",
            quantidade_t: 10,
            usina: { nome_fantasia: null, razao_social: "Usina LTDA", latitude: -23.4, longitude: -46.4 },
          },
        ],
        error: null,
      },
      producao_etapa: {
        data: [
          {
            id: "etapa-1",
            unidade: "m3",
            quantidade: 350,
            trecho: { latitude: -23.35, longitude: -46.35 },
            periodo: { mes_referencia: "2026-09-01" },
          },
        ],
        error: null,
      },
      ensaio: {
        data: [
          {
            id: "ens-1",
            laboratorio_id: "lab-1",
            data: "2026-09-04T08:00:00+00:00",
            laboratorio: { nome: "Lab Central", latitude: -23.6, longitude: -46.6 },
          },
        ],
        error: null,
      },
    });

    const result = await loadCamadasAnaliticas(JANELA_TESTE);

    expect(result.producao_usinas[0]).toMatchObject({
      id: "lote-1",
      usinaId: "us-1",
      usinaNome: "Usina Alpha",
      quantidadeT: 123.4,
      dataUsinagem: "2026-09-01",
    });
    // FK explícita no select: sem ela o embed aliado consome a coluna no
    // PostgREST e o agrupamento por obra quebra (cada NC viraria 1 bolha).
    expect(result.ncs_encerradas.map((p) => p.id)).toEqual(["nc-2"]);
    expect(result.ncs_canceladas.map((p) => p.id)).toEqual(["nc-3"]);
    expect(result.ncs_tratamento).toHaveLength(1);
    expect(result.ncs_tratamento[0]).toMatchObject({
      obraId: "obra-1",
      obraNome: "Obra Alpha",
      criadoEm: "2026-09-01T10:00:00+00:00",
    });
    expect(result.rap_patios[0]).toMatchObject({
      patioId: "patio-1",
      patioNome: "Pátio",
      massaT: 42.5,
      data: "2026-08-20",
    });
    expect(result.aplicacao_massa[0]).toMatchObject({
      latitude: -23.3,
      quantidadeT: 80,
      dataAplicacao: "2026-09-02",
    });
    expect(result.nfe_usinas[0]).toMatchObject({
      usinaId: "us-2",
      usinaNome: "Usina LTDA",
      quantidadeT: 10,
      dataNf: "2026-09-03",
    });
    expect(result.producao_empreiteira[0]).toMatchObject({
      unidade: "m3",
      quantidade: 350,
      mesReferencia: "2026-09-01",
    });
    expect(result.ensaios_laboratorio[0]).toMatchObject({
      laboratorioId: "lab-1",
      laboratorioNome: "Lab Central",
    });

    // Decisões de status conservador (estilo T-102, 2026-09-10) travadas:
    expect(filtrosChamados).toContain("tarefa.eq(origem_tipo,nc)");
    expect(filtrosChamados).toContain("aplicacao_cbuq.in(status,em_execucao|liberada)");
    expect(filtrosChamados).toContain("nota_fiscal.neq(status,rascunho)");
    expect(filtrosChamados).toContain("nota_fiscal.not(usina_id,is,null)");
    // A visão já deixa de fora a fresagem excluída e a cancelada.
    expect(filtrosChamados).toContain("vw_rap_massa.eq(tipo,fresagem)");
    expect(filtrosChamados).toContain("producao_etapa.is(excluido_em,null)");
    expect(filtrosChamados).toContain("ensaio.not(laboratorio_id,is,null)");

    // T-49: a bolha de produção não filtrava status nenhum e divergia do
    // gráfico da /usinas (T-102), que usa LOTE_STATUS_BI. Dois números para a
    // mesma pergunta — travado aqui para não voltar.
    expect(filtrosChamados).toContain("lote_usinagem.in(status,valido|bloqueado|liberado)");
  });

  it("T-49: TODA camada analítica recorta a janela no servidor, no seu campo de data canônico", async () => {
    // O modo de falha original era silencioso: sem `gte`/`lte`, a página
    // trazia o histórico inteiro de todas as obras acessíveis e o filtro do
    // T-155 só escondia no navegador — sem erro, sem truncamento, só
    // crescendo. Esta asserção é o portão que impede a regressão.
    listAccessibleObrasMock.mockResolvedValueOnce([{ id: OBRA_A.id }]);
    supabaseMock = buildSupabase({});

    await loadCamadasAnaliticas(JANELA_TESTE);

    // Colunas `date` — inclusive nas duas pontas.
    expect(filtrosChamados).toContain("lote_usinagem.gte(data_usinagem,2026-06-01)");
    expect(filtrosChamados).toContain("lote_usinagem.lte(data_usinagem,2026-09-13)");
    expect(filtrosChamados).toContain("vw_rap_massa.gte(data,2026-06-01)");
    expect(filtrosChamados).toContain("vw_rap_massa.lte(data,2026-09-13)");
    expect(filtrosChamados).toContain("aplicacao_cbuq.gte(data_aplicacao,2026-06-01)");
    expect(filtrosChamados).toContain("aplicacao_cbuq.lte(data_aplicacao,2026-09-13)");
    expect(filtrosChamados).toContain("nota_fiscal.gte(data_nf,2026-06-01)");
    expect(filtrosChamados).toContain("nota_fiscal.lte(data_nf,2026-09-13)");
    // Embed: filtra pela coluna do período de medição (exige `!inner`).
    expect(filtrosChamados).toContain("producao_etapa.gte(periodo.mes_referencia,2026-06-01)");
    expect(filtrosChamados).toContain("producao_etapa.lte(periodo.mes_referencia,2026-09-13)");

    // Colunas `timestamptz` — `lt` com o dia SEGUINTE. Com `lte` contra
    // `2026-09-13` a comparação seria contra 00:00 e o último dia inteiro
    // sumiria da camada.
    expect(filtrosChamados).toContain("tarefa.gte(criado_em,2026-06-01)");
    expect(filtrosChamados).toContain("tarefa.lt(criado_em,2026-09-14)");
    expect(filtrosChamados).toContain("ensaio.gte(data,2026-06-01)");
    expect(filtrosChamados).toContain("ensaio.lt(data,2026-09-14)");

    // Nenhuma das 7 consultas pode ficar de fora: 2 filtros de data em cada (as 3 camadas de NC saem de uma só).
    const filtrosDeData = filtrosChamados.filter((f) => /\.(gte|lte|lt)\(/.test(f));
    expect(filtrosDeData).toHaveLength(14);
  });

  it("descarta registros cuja entidade agrupadora não tem lat/lng (ou nem existe)", async () => {
    listAccessibleObrasMock.mockResolvedValueOnce([{ id: OBRA_A.id }]);
    supabaseMock = buildSupabase({
      lote_usinagem: {
        data: [
          {
            id: "lote-ok",
            usina_id: "us-1",
            quantidade_usinada_t: 100,
            data_usinagem: "2026-09-01",
            usina: { nome_fantasia: "Usina Alpha", razao_social: null, latitude: -23.5, longitude: -46.6 },
          },
          {
            id: "lote-sem-geo",
            usina_id: "us-2",
            quantidade_usinada_t: 50,
            data_usinagem: "2026-09-02",
            usina: { nome_fantasia: null, razao_social: null, latitude: null, longitude: null },
          },
        ],
        error: null,
      },
      ensaio: {
        data: [
          {
            id: "ens-ok",
            laboratorio_id: "lab-1",
            data: "2026-09-04T08:00:00+00:00",
            laboratorio: { nome: "Lab", latitude: -23.6, longitude: -46.6 },
          },
          { id: "ens-sem-lab", laboratorio_id: "lab-2", data: "2026-09-04T08:00:00+00:00", laboratorio: null },
        ],
        error: null,
      },
    });

    const result = await loadCamadasAnaliticas(JANELA_TESTE);

    expect(result.producao_usinas.map((l) => l.id)).toEqual(["lote-ok"]);
    expect(result.ensaios_laboratorio.map((e) => e.id)).toEqual(["ens-ok"]);
  });

  it("producao_empreiteira pula etapa sem período de medição (sem data canônica)", async () => {
    listAccessibleObrasMock.mockResolvedValueOnce([{ id: OBRA_A.id }]);
    supabaseMock = buildSupabase({
      producao_etapa: {
        data: [
          {
            id: "com-periodo",
            unidade: "t",
            quantidade: 1,
            trecho: { latitude: -23.5, longitude: -46.6 },
            periodo: { mes_referencia: "2026-09-01" },
          },
          {
            id: "sem-periodo",
            unidade: "t",
            quantidade: 2,
            trecho: { latitude: -23.5, longitude: -46.6 },
            periodo: null,
          },
        ],
        error: null,
      },
    });

    const result = await loadCamadasAnaliticas(JANELA_TESTE);

    expect(result.producao_empreiteira.map((e) => e.id)).toEqual(["com-periodo"]);
  });

  it("erro numa query degrada só aquela camada para [] — mapa segue útil", async () => {
    listAccessibleObrasMock.mockResolvedValueOnce([{ id: OBRA_A.id }]);
    supabaseMock = buildSupabase({
      lote_usinagem: { data: null, error: { message: "timeout" } },
      ensaio: {
        data: [
          {
            id: "ens-1",
            laboratorio_id: "lab-1",
            data: "2026-09-04T08:00:00+00:00",
            laboratorio: { nome: "Lab Central", latitude: 1, longitude: 2 },
          },
        ],
        error: null,
      },
    });

    const result = await loadCamadasAnaliticas(JANELA_TESTE);

    expect(result.producao_usinas).toEqual([]);
    expect(result.ensaios_laboratorio).toHaveLength(1);
  });
});
