import { describe, it, expect, vi, beforeEach } from "vitest";

const m = vi.hoisted(() => ({
  listAccessibleObras: vi.fn(),
  warn: vi.fn(),
  inMock: vi.fn(),
  isMock: vi.fn(),
  select: vi.fn(),
  from: vi.fn(),
  result: { data: [] as unknown[] | null, error: null as unknown },
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/auth", () => ({ listAccessibleObras: m.listAccessibleObras }));
vi.mock("@/lib/logger", () => ({ logger: { warn: m.warn } }));
vi.mock("@/lib/supabase-server", () => ({
  createServerClient: async () => ({ from: m.from }),
}));

import { carregarNiveisParaEscolha, carregarObrasParaEscolha, montarObraEscolha } from "../escolha_queries";

const resumo = { id: "o1", nome: "Restauração", codigo: "RS-01", role: "gestor", projeto_id: "p1", projeto_nome: "Rota", projeto_codigo: null };

describe("montarObraEscolha", () => {
  it("converte status, ponto, km em texto e linha GeoJSON", () => {
    const o = montarObraEscolha(resumo, {
      id: "o1", status: "pausado",
      geom: { type: "Point", coordinates: [-39.5, -10.1] },
      obra_faixa: [
        { id: "f2", ordem: 2, rodovia: "BR-116", km_inicial: "150.000", km_final: "200.500", sentido: null, geom_linha: null },
        { id: "f1", ordem: 1, rodovia: "BR-116", km_inicial: 100, km_final: 150, sentido: "crescente",
          geom_linha: { type: "LineString", coordinates: [[-39, -10], [-39.1, -10.2]] } },
      ],
    });
    expect(o.situacao).toBe("pausado");
    expect(o.ponto).toEqual([-39.5, -10.1]);
    expect(o.faixas.map((f) => f.id)).toEqual(["f1", "f2"]);
    expect(o.faixas[1]).toMatchObject({ km_inicial: 150, km_final: 200.5, linha: null });
    expect(o.faixas[0].linha).toEqual([[-39, -10], [-39.1, -10.2]]);
    expect(o).toMatchObject({ nome: "Restauração", role: "gestor", projeto_nome: "Rota" });
  });
  it("tipo_detalhe: vem da obra; sem ele = null", () => {
    const linha = (extra: object) => ({ id: "o1", status: "ativo", geom: null, obra_faixa: [], ...extra });
    expect(montarObraEscolha(resumo, linha({ tipo_detalhe: "Trevo completo" })).tipo_detalhe).toBe("Trevo completo");
    expect(montarObraEscolha(resumo, linha({})).tipo_detalhe).toBeNull();
  });
  it("tipo_rotulo: catálogo vence; tipo do cliente como objeto ou array; sem tipo = null", () => {
    const linha = (extra: object) => ({ id: "o1", status: "ativo", geom: null, obra_faixa: [], ...extra });
    expect(montarObraEscolha(resumo, linha({ tipo_catalogo: "acostamento", tipo_obra_cliente: { nome: "Outro" } })).tipo_rotulo).toBe("Acostamento");
    expect(montarObraEscolha(resumo, linha({ tipo_catalogo: null, tipo_obra_cliente: { nome: "Tipo X" } })).tipo_rotulo).toBe("Tipo X");
    expect(montarObraEscolha(resumo, linha({ tipo_catalogo: null, tipo_obra_cliente: [{ nome: "Tipo Y" }] })).tipo_rotulo).toBe("Tipo Y");
    expect(montarObraEscolha(resumo, linha({ tipo_catalogo: null, tipo_obra_cliente: null })).tipo_rotulo).toBeNull();
    expect(montarObraEscolha(resumo, undefined).tipo_rotulo).toBeNull();
  });
  it("tipo_chave = tipo_catalogo; ausente = null (T-212)", () => {
    const linha = (extra: object) => ({ id: "o1", status: "ativo", geom: null, obra_faixa: [], ...extra });
    expect(montarObraEscolha(resumo, linha({ tipo_catalogo: "oae" })).tipo_chave).toBe("oae");
    expect(montarObraEscolha(resumo, linha({ tipo_catalogo: null })).tipo_chave).toBeNull();
    expect(montarObraEscolha(resumo, undefined).tipo_chave).toBeNull();
  });

  it("th_principal (T-211): repassa o gravado na obra; sem linha ou sem valor = null", () => {
    const linha = (extra: object) => ({ id: "o1", status: "ativo", geom: null, obra_faixa: [], ...extra });
    expect(montarObraEscolha(resumo, linha({ th_principal: "Duplicação" })).th_principal).toBe("Duplicação");
    expect(montarObraEscolha(resumo, linha({})).th_principal).toBeNull();
    expect(montarObraEscolha(resumo, undefined).th_principal).toBeNull();
  });
  it("T-281: lote, TH, principal e lado da pista nova vêm da linha; ausentes viram null", () => {
    const linha = (extra: object) => ({ id: "o1", status: "ativo", geom: null, obra_faixa: [], ...extra });
    expect(montarObraEscolha(resumo, linha({
      lote_concessao_id: "l1", trecho_homogeneo_id: "t1", obra_principal_id: "o0", lado_pista_nova: "direito",
    }))).toMatchObject({ lote_id: "l1", th_id: "t1", principal_id: "o0", lado_pista_nova: "direito" });
    expect(montarObraEscolha(resumo, linha({}))).toMatchObject({ lote_id: null, th_id: null, principal_id: null, lado_pista_nova: null });
    expect(montarObraEscolha(resumo, linha({ lado_pista_nova: "xx" })).lado_pista_nova).toBeNull();
    expect(montarObraEscolha(resumo, undefined)).toMatchObject({ lote_id: null, th_id: null, principal_id: null, lado_pista_nova: null });
  });
  it("T-282: localização do acesso vem de localizacao_estado; valor desconhecido, ausente ou sem linha = null", () => {
    const linha = (extra: object) => ({ id: "o1", status: "ativo", geom: null, obra_faixa: [], ...extra });
    expect(montarObraEscolha(resumo, linha({ localizacao_estado: "provisoria" })).localizacao).toBe("provisoria");
    expect(montarObraEscolha(resumo, linha({ localizacao_estado: "confirmada" })).localizacao).toBe("confirmada");
    expect(montarObraEscolha(resumo, linha({ localizacao_estado: "xx" })).localizacao).toBeNull();
    expect(montarObraEscolha(resumo, linha({ localizacao_estado: null })).localizacao).toBeNull();
    expect(montarObraEscolha(resumo, linha({})).localizacao).toBeNull();
    expect(montarObraEscolha(resumo, undefined).localizacao).toBeNull();
  });
  it("obra que a 2ª leitura não devolveu fica sem localização e encerrada não — segue o padrão seguro", () => {
    const o = montarObraEscolha(resumo, undefined);
    expect(o).toMatchObject({ situacao: "ativo", ponto: null, faixas: [] });
  });
  it("geometria malformada vira null em vez de quebrar", () => {
    const o = montarObraEscolha(resumo, { id: "o1", status: "ativo", geom: "0101000020", obra_faixa: [
      { id: "f", ordem: 1, rodovia: "BR-116", km_inicial: 1, km_final: 2, sentido: null, geom_linha: { type: "LineString", coordinates: "x" } },
    ] });
    expect(o.ponto).toBeNull();
    expect(o.faixas[0].linha).toBeNull();
  });
});

describe("carregarObrasParaEscolha", () => {
  const r = (id: string, projeto_id: string, nome = id) => ({ ...resumo, id, nome, projeto_id });

  beforeEach(() => {
    vi.clearAllMocks();
    m.result = { data: [], error: null };
    // from().select().in().is() -> resultado; .in/.is encadeáveis.
    m.isMock.mockImplementation(() => Promise.resolve(m.result));
    m.inMock.mockImplementation(() => ({ is: m.isMock }));
    m.select.mockImplementation(() => ({ in: m.inMock }));
    m.from.mockImplementation(() => ({ select: m.select }));
  });

  it("filtra por projeto_id sem repetição e por excluido_em nulo, nunca por lista de obras", async () => {
    m.listAccessibleObras.mockResolvedValue([r("a", "p1"), r("b", "p1"), r("c", "p2")]);

    await carregarObrasParaEscolha();

    expect(m.from).toHaveBeenCalledWith("obra");
    expect(m.inMock).toHaveBeenCalledTimes(1);
    expect(m.inMock).toHaveBeenCalledWith("projeto_id", ["p1", "p2"]);
    expect(m.isMock).toHaveBeenCalledWith("excluido_em", null);
    expect(m.select.mock.calls[0][0]).toContain("tipo_catalogo, th_principal, tipo_obra_cliente(nome)");
    expect(m.select.mock.calls[0][0]).toContain("lote_concessao_id, trecho_homogeneo_id, obra_principal_id, lado_pista_nova");
  });

  const ERRO_42703 = () => Promise.resolve({ data: null, error: { code: "42703" } });
  const OK_PAUSADO = () => Promise.resolve({ data: [{ id: "o1", status: "pausado", geom: null, obra_faixa: [] }], error: null });

  it("T-282: lê localizacao_estado junto das colunas do T-281", async () => {
    m.listAccessibleObras.mockResolvedValue([r("o1", "p1")]);
    await carregarObrasParaEscolha();
    expect(m.select.mock.calls[0][0]).toContain("localizacao_estado");
  });

  it("T-282: banco sem a coluna da localização — 2ª leitura só tira ela e mantém as colunas do T-281", async () => {
    m.listAccessibleObras.mockResolvedValue([r("o1", "p1")]);
    m.isMock.mockImplementationOnce(ERRO_42703).mockImplementationOnce(() => Promise.resolve({
      data: [{ id: "o1", status: "pausado", geom: null, trecho_homogeneo_id: "t1", obra_principal_id: null, obra_faixa: [] }], error: null,
    }));
    const obras = await carregarObrasParaEscolha();
    expect(m.select).toHaveBeenCalledTimes(2);
    expect(m.select.mock.calls[1][0]).not.toContain("localizacao_estado");
    expect(m.select.mock.calls[1][0]).toContain("lote_concessao_id, trecho_homogeneo_id, obra_principal_id, lado_pista_nova");
    expect(m.select.mock.calls[1][0]).toContain("th_principal");
    expect(obras?.[0]).toMatchObject({ situacao: "pausado", th_id: "t1", localizacao: null });
  });

  it("T-281: banco sem as colunas novas — a 3ª leitura tira também as do T-281 e mantém faixas e situação", async () => {
    m.listAccessibleObras.mockResolvedValue([r("o1", "p1")]);
    m.isMock.mockImplementationOnce(ERRO_42703).mockImplementationOnce(ERRO_42703).mockImplementationOnce(OK_PAUSADO);
    const obras = await carregarObrasParaEscolha();
    expect(m.select).toHaveBeenCalledTimes(3);
    for (const c of ["lote_concessao_id", "trecho_homogeneo_id", "obra_principal_id", "lado_pista_nova", "localizacao_estado"]) {
      expect(m.select.mock.calls[2][0]).not.toContain(c);
    }
    expect(obras?.[0]).toMatchObject({ situacao: "pausado", lote_id: null, th_id: null, localizacao: null });
  });

  it("T-211: banco ainda sem a coluna th_principal — a última leitura tira ela e mantém faixas e situação", async () => {
    m.listAccessibleObras.mockResolvedValue([r("o1", "p1")]);
    m.isMock.mockImplementationOnce(ERRO_42703).mockImplementationOnce(ERRO_42703).mockImplementationOnce(OK_PAUSADO);
    const obras = await carregarObrasParaEscolha();
    expect(m.select).toHaveBeenCalledTimes(3);
    expect(m.select.mock.calls[2][0]).not.toContain("th_principal");
    expect(obras?.[0]).toMatchObject({ situacao: "pausado", th_principal: null });
  });

  it("sem sessão (null) devolve null", async () => {
    m.listAccessibleObras.mockResolvedValue(null);
    expect(await carregarObrasParaEscolha()).toBeNull();
  });

  it("lista vazia devolve [] sem consultar", async () => {
    m.listAccessibleObras.mockResolvedValue([]);
    expect(await carregarObrasParaEscolha()).toEqual([]);
    expect(m.from).not.toHaveBeenCalled();
  });

  it("linha de obra fora dos resumos não é devolvida; as dos resumos recebem situação", async () => {
    m.listAccessibleObras.mockResolvedValue([r("a", "p1")]);
    m.result = {
      data: [
        { id: "a", status: "pausado", geom: null, obra_faixa: [] },
        { id: "intrusa", status: "ativo", geom: null, obra_faixa: [] },
      ],
      error: null,
    };

    const obras = await carregarObrasParaEscolha();

    expect(obras?.map((o) => o.id)).toEqual(["a"]);
    expect(obras?.[0].situacao).toBe("pausado");
  });

  it("erro na 2ª leitura devolve as obras (degradado) e registra o aviso", async () => {
    m.listAccessibleObras.mockResolvedValue([r("a", "p1")]);
    m.result = { data: null, error: { message: "fetch failed" } };

    const obras = await carregarObrasParaEscolha();

    expect(obras).toHaveLength(1);
    expect(obras?.[0]).toMatchObject({ id: "a", situacao: "ativo", faixas: [] });
    expect(m.warn).toHaveBeenCalledTimes(1);
  });
});

describe("carregarNiveisParaEscolha", () => {
  type Res = { data: unknown[] | null; error: unknown };
  const tabelas: Record<string, Res> = {};
  const chamadas: { tabela: string; select: string; filtros: unknown[][] }[] = [];

  beforeEach(() => {
    vi.clearAllMocks();
    chamadas.length = 0;
    for (const k of Object.keys(tabelas)) delete tabelas[k];
    m.from.mockImplementation((tabela: string) => ({
      select: (sel: string) => {
        const reg = { tabela, select: sel, filtros: [] as unknown[][] };
        chamadas.push(reg);
        const q: Record<string, unknown> = {};
        const enc = (nome: string) => (...a: unknown[]) => { reg.filtros.push([nome, ...a]); return q; };
        q.in = enc("in"); q.is = enc("is"); q.eq = enc("eq");
        q.then = (ok: (v: Res) => unknown, ko: (e: unknown) => unknown) =>
          Promise.resolve(tabelas[tabela] ?? { data: [], error: null }).then(ok, ko);
        return q;
      },
    }));
  });

  it("lê projeto, lote e TH (com faixas embutidas, só na malha) e monta os níveis", async () => {
    tabelas.projeto = { data: [{ id: "p1", rotulo_lote: "Zona" }], error: null };
    tabelas.lote_concessao = { data: [{ id: "l1", codigo: "L1", descricao: null, projeto_id: "p1" }], error: null };
    tabelas.trecho_homogeneo = { data: [{
      id: "t1", codigo: "TH01", projeto_id: "p1", lote_concessao_id: "l1", ordem: 1, extensao_km: "12.500",
      geom_desenho: { type: "MultiLineString", coordinates: [[[-39, -10], [-39.1, -10.1]]] },
      trecho_homogeneo_faixa: [{ rodovia: "BR-116", km_inicial: "0.000", km_final: "12.500" }],
    }, { id: "t2", codigo: "TH02", projeto_id: "p1", lote_concessao_id: null, ordem: 2, extensao_km: null,
      geom_desenho: "lixo", trecho_homogeneo_faixa: null }], error: null };

    const n = await carregarNiveisParaEscolha(["p1"]);

    expect(n.projetos).toEqual([{ id: "p1", rotulo_lote: "Zona" }]);
    expect(n.lotes).toEqual([{ id: "l1", codigo: "L1", descricao: null, projeto_id: "p1" }]);
    expect(n.ths[0]).toEqual({
      id: "t1", codigo: "TH01", projeto_id: "p1", lote_concessao_id: "l1", ordem: 1, extensao_km: 12.5,
      linha: { type: "MultiLineString", coordinates: [[[-39, -10], [-39.1, -10.1]]] },
      faixas: [{ rodovia: "BR-116", km_inicial: 0, km_final: 12.5 }],
    });
    expect(n.ths[1]).toMatchObject({ linha: null, faixas: [], extensao_km: null });
    const por = Object.fromEntries(chamadas.map((c) => [c.tabela, c]));
    expect(por.trecho_homogeneo.select).toContain("trecho_homogeneo_faixa(rodovia, km_inicial, km_final)");
    expect(por.trecho_homogeneo.filtros).toContainEqual(["eq", "na_malha", true]);
    expect(por.trecho_homogeneo.filtros).toContainEqual(["in", "projeto_id", ["p1"]]);
    expect(por.lote_concessao.filtros).toContainEqual(["is", "excluido_em", null]);
    expect(por.projeto.filtros).toContainEqual(["in", "id", ["p1"]]);
  });

  it("sem projetos não consulta", async () => {
    expect(await carregarNiveisParaEscolha([])).toEqual({ projetos: [], lotes: [], ths: [] });
    expect(m.from).not.toHaveBeenCalled();
  });

  it("tabelas/colunas ainda inexistentes (migration não rodou): níveis vazios, sem aviso", async () => {
    tabelas.projeto = { data: null, error: { code: "42703" } };
    tabelas.trecho_homogeneo = { data: null, error: { code: "42P01" } };
    tabelas.lote_concessao = { data: [{ id: "l1", codigo: "L1", descricao: null, projeto_id: "p1" }], error: null };
    expect(await carregarNiveisParaEscolha(["p1"])).toEqual({ projetos: [], lotes: [], ths: [] });
    expect(m.warn).not.toHaveBeenCalled();
  });

  it("PGRST200/PGRST205 (embed ou tabela fora do cache) também contam como migration pendente", async () => {
    tabelas.trecho_homogeneo = { data: null, error: { code: "PGRST200" } };
    expect(await carregarNiveisParaEscolha(["p1"])).toEqual({ projetos: [], lotes: [], ths: [] });
    tabelas.trecho_homogeneo = { data: null, error: { code: "PGRST205" } };
    expect(await carregarNiveisParaEscolha(["p1"])).toEqual({ projetos: [], lotes: [], ths: [] });
    expect(m.warn).not.toHaveBeenCalled();
  });

  it("erro real: registra o aviso (como a leitura das obras) e devolve níveis vazios", async () => {
    tabelas.lote_concessao = { data: null, error: { message: "fetch failed" } };
    expect(await carregarNiveisParaEscolha(["p1"])).toEqual({ projetos: [], lotes: [], ths: [] });
    expect(m.warn).toHaveBeenCalledTimes(1);
  });
});
