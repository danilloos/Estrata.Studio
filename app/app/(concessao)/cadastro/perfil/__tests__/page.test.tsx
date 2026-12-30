import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, within } from "@testing-library/react";

/**
 * Página /cadastro/perfil: a tela "Perfil da rodovia". Todos os usuários da concessão veem; só o administrador edita
 * (`podeAdministrar`, a mesma função da action). A tela filtra por rodovia e por intervalo de marcos (km da concessão),
 * no URL; o código do trecho SNV é só informação. No máximo 30 km por consulta.
 */
const h = vi.hoisted(() => ({
  admin: false,
  concessoes: [{ id: "11111111-1111-1111-1111-111111111111", nome: "Concessão Exemplo" }] as { id: string; nome: string }[],
  eixos: { ok: true, eixos: [] } as unknown,
  trechos: { ok: true, trechos: [] } as unknown,
  marcos: { ok: true, marcos: [] } as unknown,
  intervalo: vi.fn(),
  estrutura: vi.fn(async (..._a: unknown[]) => ({ ok: false })),
  virada: null as string | null,
}));

vi.mock("@/lib/auth", () => ({
  autorizar: async () => ({ userId: "u1", tenantId: "t1", isTenantAdmin: h.admin, isPlatformAdmin: false }),
  podeAdministrar: () => h.admin,
}));
vi.mock("@/lib/admin/queries", () => ({ listProjetosOptions: async () => h.concessoes }));
vi.mock("@/lib/cadastro/eixo/queries", () => ({ listarEixos: async () => h.eixos, viradaVigenteEm: async () => h.virada }));
vi.mock("@/lib/cadastro/greide/queries", () => ({
  listarTrechosDoEixo: async () => h.trechos,
  listarMarcosDoEixo: async () => h.marcos,
  carregarIntervaloPerfil: h.intervalo,
}));
vi.mock("@/lib/sondagem/estrutura_queries", () => ({ carregarEstruturaPerfil: h.estrutura }));
vi.mock("@/components/cadastro/PerfilRodovia", () => ({
  PerfilRodovia: (p: { eixoId: string; podeEditar: boolean; intervalo: { de: number; ate: number } }) => (
    <div data-testid="perfil-rodovia" data-eixo={p.eixoId} data-pode-editar={String(p.podeEditar)} data-de={p.intervalo.de} data-ate={p.intervalo.ate} />
  ),
}));

import PerfilPagina from "../page";

const C = "11111111-1111-1111-1111-111111111111";
const E1 = "44444444-4444-4444-4444-444444444441";
const E2 = "44444444-4444-4444-4444-444444444442";
const eixo = (id: string, codigo: string, tipo = "PS", rodovia = "BR-999") => ({
  id,
  codigo,
  rodovia,
  uf: "BA",
  tipo,
  sentido: null,
  cenario: "EXISTENTE",
  vig_ini: "2026-12-16",
  vig_fim: null,
  partes: 2,
});
const TRECHOS = [
  { trecho_snv: "999BBA0010", km_snv_ini: 20, km_snv_fim: 20.4 },
  { trecho_snv: "999BBA0020", km_snv_ini: 0, km_snv_fim: 0.6 },
];
// Marcos inventados: o trecho 0010 cobre os marcos 10 a 60; o 0020, 60,5 a 80.
const MARCOS = [
  { kmConc: 10, kmSnv: 20, trechoSnv: "999BBA0010" },
  { kmConc: 60, kmSnv: 20.4, trechoSnv: "999BBA0010" },
  { kmConc: 60.5, kmSnv: 0, trechoSnv: "999BBA0020" },
  { kmConc: 80, kmSnv: 0.6, trechoSnv: "999BBA0020" },
];
const DADOS = (de: number, ate: number) => ({
  ok: true,
  dados: { de, ate, trechos: [{ trecho: "999BBA0010", kmSnvIni: 20, kmSnvFim: 20.4 }], terreno: [], projeto: [], obras: [], marcosFora: [], terrenoDesatualizados: 0, datums: [] },
});

type Params = { concessao?: string; eixo?: string; de?: string; ate?: string; zona?: string; th?: string };
async function abrir(params: Params = {}) {
  const ui = await PerfilPagina({ searchParams: Promise.resolve(params) });
  return render(ui);
}

beforeEach(() => {
  h.admin = false;
  h.concessoes = [{ id: C, nome: "Concessão Exemplo" }];
  h.eixos = { ok: true, eixos: [eixo(E1, "BR999BA-PS")] };
  h.trechos = { ok: true, trechos: TRECHOS };
  h.marcos = { ok: true, marcos: MARCOS };
  h.intervalo.mockReset().mockImplementation(async (_e, _t, _m, de: number, ate: number) => DADOS(de, ate));
  h.virada = null;
});

describe("página /cadastro/perfil", () => {
  it("virada nos últimos 30 dias: aviso curto com a data e sem km anterior", async () => {
    h.virada = "2026-12-10T15:00:00+00:00";
    await abrir();
    expect(screen.getByRole("status")).toHaveTextContent(
      "O eixo desta concessão foi atualizado em 10/12/2026. Os km mostrados já são os novos."
    );
  });

  it("sem virada vigente: nenhum aviso", async () => {
    await abrir();
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("o seletor só oferece eixo em uso: o encerrado (vig_fim preenchido) fica de fora", async () => {
    h.eixos = { ok: true, eixos: [{ ...eixo(E1, "BR999BA-PS"), vig_fim: "2026-12-10" }, eixo(E2, "BR999BA-PS2")] };
    await abrir();
    expect(screen.getByTestId("perfil-rodovia")).toHaveAttribute("data-eixo", E2);
  });

  it("tem o título Perfil da rodovia e as abas do Cadastro Rodoviário", async () => {
    await abrir();
    expect(screen.getByRole("heading", { level: 1, name: "Perfil da rodovia" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Perfil da rodovia" })).toHaveAttribute("aria-current", "page");
  });

  it("um eixo principal só: sem filtro no URL abre nos primeiros 10 km dos marcos e lê por intervalo", async () => {
    await abrir();
    const tela = screen.getByTestId("perfil-rodovia");
    expect(tela).toHaveAttribute("data-eixo", E1);
    expect(tela).toHaveAttribute("data-de", "10");
    expect(tela).toHaveAttribute("data-ate", "20");
    expect(h.intervalo).toHaveBeenCalledTimes(1);
    expect(h.intervalo).toHaveBeenCalledWith(E1, TRECHOS, MARCOS, 10, 20, C);
  });

  it("os filtros: Do marco km e Até o marco km com o intervalo em uso; sem seletor de trecho SNV", async () => {
    await abrir();
    expect(screen.getByLabelText("Do marco km")).toHaveValue("10");
    expect(screen.getByLabelText("Até o marco km")).toHaveValue("20");
    expect(screen.queryByLabelText(/trecho snv/i)).toBeNull();
    expect(screen.queryByRole("combobox")).toBeNull();
  });

  it("o formulário é GET e leva a concessão: o link do filtro é compartilhável", async () => {
    const { container } = await abrir();
    const form = container.querySelector("form[data-testid='perfil-filtros']") as HTMLFormElement;
    expect(form.method).toBe("get");
    expect(form.querySelector("input[name='concessao']")).toHaveValue(C);
    expect(form.querySelector("input[name='de']")).not.toBeNull();
    expect(form.querySelector("input[name='ate']")).not.toBeNull();
  });

  it("os filtros ficam numa grade que aceita mais campos e não têm zona nem trecho homogêneo", async () => {
    const { container } = await abrir();
    const grade = container.querySelector("[data-testid='perfil-filtros-grade']") as HTMLElement;
    expect(grade.className).toMatch(/grid/);
    expect(screen.queryByLabelText(/zona/i)).toBeNull();
    expect(screen.queryByLabelText(/homog/i)).toBeNull();
  });

  describe("filtros de zona e trecho homogêneo", () => {
    // Marcos inventados com zona e TH: TH-01 (Rural) 10 a 35; TH-02 (Urbana) 35,02 a 60; TH-03 (Rural) 60,5 a 80.
    const ZT = [
      { kmConc: 10, kmSnv: 20, trechoSnv: "999BBA0010", zona: "Rural", th: "TH-01" },
      { kmConc: 35, kmSnv: 20.2, trechoSnv: "999BBA0010", zona: "Rural", th: "TH-01" },
      { kmConc: 35.02, kmSnv: 20.3, trechoSnv: "999BBA0010", zona: "Urbana", th: "TH-02" },
      { kmConc: 60, kmSnv: 20.4, trechoSnv: "999BBA0010", zona: "Urbana", th: "TH-02" },
      { kmConc: 60.5, kmSnv: 0, trechoSnv: "999BBA0020", zona: "Rural", th: "TH-03" },
      { kmConc: 80, kmSnv: 0.6, trechoSnv: "999BBA0020", zona: "Rural", th: "TH-03" },
    ];
    beforeEach(() => {
      h.marcos = { ok: true, marcos: ZT };
    });

    it("oferece só as zonas e os TH que existem nos marcos", async () => {
      await abrir();
      const zona = screen.getByLabelText("Zona");
      expect(within(zona).getAllByRole("option").map((o) => o.textContent)).toEqual(["Todas", "Rural", "Urbana"]);
      const th = screen.getByLabelText("Trecho homogêneo");
      expect(within(th).getAllByRole("option").map((o) => o.textContent)).toEqual([
        "Todos",
        "TH-01 · km 10,000 a 35,000",
        "TH-02 · km 35,020 a 60,000",
        "TH-03 · km 60,500 a 80,000",
      ]);
    });
    it("mostra a zona e o TH do intervalo aberto", async () => {
      await abrir({ de: "30", ate: "40" });
      expect(screen.getByTestId("perfil-zonas")).toHaveTextContent("Zona: Rural, Urbana");
      expect(screen.getByTestId("perfil-ths")).toHaveTextContent("Trecho homogêneo: TH-01, TH-02");
    });
    it("?th= sem km escolhe o intervalo do TH e deixa o select marcado", async () => {
      await abrir({ th: "TH-03" });
      expect(h.intervalo).toHaveBeenCalledWith(E1, TRECHOS, ZT, 60.5, 80, C);
      expect(screen.getByLabelText("Trecho homogêneo")).toHaveValue("TH-03");
    });
    it("TH maior que 30 km: abre nos primeiros 30 km", async () => {
      h.marcos = { ok: true, marcos: [ZT[0], { ...ZT[1], kmConc: 45 }, { ...ZT[2], kmConc: 45.02 }, ...ZT.slice(3)] };
      await abrir({ th: "TH-01" });
      expect(h.intervalo).toHaveBeenCalledWith(E1, TRECHOS, expect.anything(), 10, 40, C);
    });
    it("km no URL vencem o TH", async () => {
      await abrir({ th: "TH-03", de: "40", ate: "50" });
      expect(h.intervalo).toHaveBeenCalledWith(E1, TRECHOS, ZT, 40, 50, C);
    });
    it("zona ou TH inválidos no URL são ignorados; TH de outra zona também", async () => {
      await abrir({ zona: "Lunar", th: "TH-99" });
      expect(screen.getByLabelText("Zona")).toHaveValue("");
      expect(screen.getByLabelText("Trecho homogêneo")).toHaveValue("");
      expect(h.intervalo).toHaveBeenCalledWith(E1, TRECHOS, ZT, 10, 20, C);
    });
    it("TH que não é da zona escolhida é ignorado", async () => {
      await abrir({ zona: "Urbana", th: "TH-01" });
      expect(screen.getByLabelText("Zona")).toHaveValue("Urbana");
      expect(screen.getByLabelText("Trecho homogêneo")).toHaveValue("");
    });
  });

  it("o código do trecho SNV fica só como texto de informação", async () => {
    await abrir();
    expect(screen.getByTestId("perfil-trechos-snv")).toHaveTextContent("Trecho SNV: 999BBA0010");
  });

  it("?de= e ?ate= (decimal pt-BR) escolhem o intervalo", async () => {
    await abrir({ de: "12,5", ate: "30" });
    expect(h.intervalo).toHaveBeenCalledWith(E1, TRECHOS, MARCOS, 12.5, 30, C);
    expect(screen.getByLabelText("Do marco km")).toHaveValue("12,5");
  });

  it("mais de 30 km: não carrega e pede um intervalo menor", async () => {
    await abrir({ de: "10", ate: "45" });
    expect(screen.getByRole("alert")).toHaveTextContent("Escolha um intervalo de até 30 km.");
    expect(h.intervalo).not.toHaveBeenCalled();
    expect(screen.queryByTestId("perfil-rodovia")).toBeNull();
    expect(screen.getByLabelText("Do marco km")).toHaveValue("10");
  });

  it("de maior ou igual a até: mensagem e nada carregado", async () => {
    await abrir({ de: "30", ate: "20" });
    expect(screen.getByRole("alert")).toHaveTextContent("O km inicial precisa ser menor que o km final.");
    expect(h.intervalo).not.toHaveBeenCalled();
  });

  it("km fora do que existe nos marcos: diz de onde a onde", async () => {
    await abrir({ de: "1", ate: "5" });
    expect(screen.getByRole("alert")).toHaveTextContent("Os marcos vão de 10,000 a 80,000.");
  });

  it("intervalo que cruza a troca de trecho SNV: lê pelo intervalo, sem escolher trecho", async () => {
    await abrir({ de: "55", ate: "65" });
    expect(h.intervalo).toHaveBeenCalledWith(E1, TRECHOS, MARCOS, 55, 65, C);
  });

  it("leitor e contratada veem a tela sem edição; administrador, com", async () => {
    await abrir();
    expect(screen.getByTestId("perfil-rodovia")).toHaveAttribute("data-pode-editar", "false");
  });

  it("administrador abre a tela com edição", async () => {
    h.admin = true;
    await abrir();
    expect(screen.getByTestId("perfil-rodovia")).toHaveAttribute("data-pode-editar", "true");
  });

  it("vários eixos principais: pede para escolher e não lê nada; marginal não entra", async () => {
    h.eixos = { ok: true, eixos: [eixo(E1, "BR999BA-PC", "PC"), eixo(E2, "BR999BA-PD", "PD"), eixo("x", "BR999BA-MD", "MD")] };
    await abrir();
    expect(screen.queryByTestId("perfil-rodovia")).toBeNull();
    expect(screen.getByText(/escolha o eixo/i)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /BR999BA-PC/ })).toHaveAttribute("href", `/cadastro/perfil?concessao=${C}&eixo=${E1}`);
    expect(screen.getByRole("link", { name: /BR999BA-PD/ })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /BR999BA-MD/ })).toBeNull();
    expect(h.intervalo).not.toHaveBeenCalled();
  });

  it("?eixo= escolhe o eixo e a rodovia vira um seletor nos filtros, porque há mais de uma", async () => {
    h.eixos = { ok: true, eixos: [eixo(E1, "BR999BA-PC", "PC"), eixo(E2, "BR999BA-PD", "PD", "BR-888")] };
    await abrir({ eixo: E2 });
    expect(screen.getByTestId("perfil-rodovia")).toHaveAttribute("data-eixo", E2);
    expect(h.intervalo).toHaveBeenCalledWith(E2, TRECHOS, MARCOS, 10, 20, C);
    const sel = screen.getByLabelText("Rodovia");
    expect(sel).toHaveValue(E2);
    expect(sel.querySelectorAll("option")).toHaveLength(2);
  });

  it("uma rodovia só: sem seletor de rodovia", async () => {
    await abrir();
    expect(screen.queryByLabelText("Rodovia")).toBeNull();
  });

  it("?eixo= desconhecido não abre nada", async () => {
    h.eixos = { ok: true, eixos: [eixo(E1, "BR999BA-PC", "PC"), eixo(E2, "BR999BA-PD", "PD")] };
    await abrir({ eixo: "44444444-4444-4444-4444-444444444449" });
    expect(screen.queryByTestId("perfil-rodovia")).toBeNull();
  });

  it("falha ao ler o intervalo: erro com o que fazer, filtros continuam", async () => {
    h.intervalo.mockResolvedValue({ ok: false });
    await abrir();
    expect(screen.getByRole("alert")).toBeInTheDocument();
    expect(screen.queryByTestId("perfil-rodovia")).toBeNull();
    expect(screen.getByLabelText("Do marco km")).toBeInTheDocument();
  });

  it("falha ao ler os marcos: erro", async () => {
    h.marcos = { ok: false };
    await abrir();
    expect(screen.getByRole("alert")).toBeInTheDocument();
    expect(h.intervalo).not.toHaveBeenCalled();
  });

  it("marcos sem km SNV: estado vazio que diz o que fazer", async () => {
    h.marcos = { ok: true, marcos: [{ kmConc: 1, kmSnv: null, trechoSnv: null }] };
    await abrir();
    expect(screen.getByText(/sem marco com km snv/i)).toBeInTheDocument();
    expect(h.intervalo).not.toHaveBeenCalled();
  });

  it("eixo sem trecho SNV: estado vazio", async () => {
    h.trechos = { ok: true, trechos: [] };
    await abrir();
    expect(screen.getByText(/sem trecho/i)).toBeInTheDocument();
    expect(screen.queryByTestId("perfil-rodovia")).toBeNull();
  });

  it("falha ao ler os trechos: erro com o que fazer", async () => {
    h.trechos = { ok: false };
    await abrir();
    expect(screen.getByRole("alert")).toBeInTheDocument();
  });

  it("sem eixo principal: estado vazio que manda gerar os eixos no Cadastro Rodoviário", async () => {
    h.eixos = { ok: true, eixos: [] };
    await abrir();
    expect(screen.getByText(/nenhum eixo principal/i)).toBeInTheDocument();
  });

  it("falha ao ler os eixos: erro", async () => {
    h.eixos = { ok: false };
    await abrir();
    expect(screen.getByRole("alert")).toBeInTheDocument();
  });

  it("várias concessões e nenhuma escolhida: pede para escolher", async () => {
    h.concessoes = [
      { id: C, nome: "Concessão Exemplo" },
      { id: "22222222-2222-2222-2222-222222222222", nome: "Concessão Modelo" },
    ];
    await abrir();
    expect(screen.getByText("Escolha a concessão.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Concessão Modelo" })).toHaveAttribute(
      "href",
      "/cadastro/perfil?concessao=22222222-2222-2222-2222-222222222222"
    );
  });

  it("sem nenhuma concessão visível: estado vazio próprio", async () => {
    h.concessoes = [];
    await abrir();
    expect(screen.getByText("Nenhuma concessão disponível")).toBeInTheDocument();
  });
});
