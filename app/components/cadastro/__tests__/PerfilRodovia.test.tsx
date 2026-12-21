import { describe, it, expect, vi, beforeEach } from "vitest";
import { act, cleanup, render, screen, fireEvent, waitFor, within } from "@testing-library/react";
import type { DadosTrecho, PontoGreide, TrechoSnv } from "@/lib/cadastro/greide/schema";

const h = vi.hoisted(() => ({
  carregar: vi.fn(),
  gravar: vi.fn(),
  remover: vi.fn(),
}));
vi.mock("@/lib/cadastro/greide/actions", () => ({
  carregarTrechoAction: h.carregar,
  gravarGreideAction: h.gravar,
  removerPontoGreideAction: h.remover,
}));

import { PerfilRodovia } from "../PerfilRodovia";

const EIXO = "44444444-4444-4444-4444-444444444444";
const TRECHOS: TrechoSnv[] = [
  { trecho_snv: "999BBA0010", km_snv_ini: 20, km_snv_fim: 20.4 },
  { trecho_snv: "999BBA0020", km_snv_ini: 0, km_snv_fim: 0.6 },
];

const ponto = (km: number, cota: number, ent: number | null, sai: number | null, comp = 0): PontoGreide => ({
  km,
  cota,
  comp_curva_m: comp,
  rampa_entrada_pct: ent,
  rampa_saida_pct: sai,
  km_pcv: null,
  km_ptv: null,
  tipo_curva: null,
  valor_k: null,
});

const T1: DadosTrecho = {
  trecho: "999BBA0010",
  terreno: [
    { km: 20, cota: 100 },
    { km: 20.2, cota: 102 },
    { km: 20.4, cota: 101 },
  ],
  greide: {
    PLANEJADO: [ponto(20, 100, null, 0.5), ponto(20.2, 101, 0.5, 0.3, 40), ponto(20.4, 101.5, 0.3, null)],
    EXECUTADO: [],
  },
};
const T2: DadosTrecho = {
  trecho: "999BBA0020",
  terreno: [],
  greide: { PLANEJADO: [], EXECUTADO: [] },
};

function montar(opcoes: { podeEditar?: boolean; inicial?: DadosTrecho | null } = {}) {
  return render(
    <PerfilRodovia
      eixoId={EIXO}
      eixoCodigo="BR999BA-PS"
      trechos={TRECHOS}
      indiceInicial={0}
      inicial={opcoes.inicial === undefined ? T1 : opcoes.inicial}
      podeEditar={opcoes.podeEditar ?? false}
    />
  );
}

beforeEach(() => {
  h.carregar.mockReset().mockImplementation(async (_e: string, trecho: string) => ({
    ok: true,
    dados: trecho === "999BBA0020" ? T2 : T1,
  }));
  h.gravar.mockReset();
  h.remover.mockReset();
});

describe("PerfilRodovia: desenho e leitura", () => {
  it("mostra o exagero vertical por escrito, em automático, e passa a 10x pela caixa", () => {
    montar();
    expect(screen.getByTestId("exagero-vertical").textContent).toMatch(/^Exagero vertical: \d+(,\d)?x \(automático\)$/);
    fireEvent.click(screen.getByRole("checkbox", { name: "Exagero 10x" }));
    expect(screen.getByTestId("exagero-vertical").textContent).toBe("Exagero vertical: 10x");
    fireEvent.click(screen.getByRole("checkbox", { name: "Exagero 10x" }));
    expect(screen.getByTestId("exagero-vertical").textContent).toMatch(/automático/);
  });

  it("o desenho tem título, descrição e a linha do terreno; cenário sem ponto não aparece", () => {
    montar();
    const svg = screen.getByRole("group", { name: /perfil longitudinal/i });
    expect(svg).toHaveAccessibleName(/perfil.*999BBA0010/i);
    expect(svg).toHaveAccessibleDescription(/cota/i);
    expect(screen.getByTestId("serie-terreno")).toBeInTheDocument();
    expect(screen.getByTestId("serie-PLANEJADO")).toBeInTheDocument();
    expect(screen.queryByTestId("serie-EXECUTADO")).toBeNull();
    expect(screen.queryByTestId("serie-EXISTENTE")).toBeNull();
  });

  it("ligar e desligar um cenário põe e tira a série do desenho; a legenda tem a caixa de cada um", () => {
    montar();
    const caixa = screen.getByRole("checkbox", { name: "Planejado" });
    expect(caixa).toBeChecked();
    fireEvent.click(caixa);
    expect(screen.queryByTestId("serie-PLANEJADO")).toBeNull();
    fireEvent.click(caixa);
    expect(screen.getByTestId("serie-PLANEJADO")).toBeInTheDocument();
  });

  it("a legenda mostra Planejado e Executado só quando o trecho tem ponto do cenário; Existente não existe", () => {
    montar();
    expect(screen.getByRole("checkbox", { name: "Planejado" })).toBeInTheDocument();
    expect(screen.queryByRole("checkbox", { name: "Executado" })).toBeNull();
    expect(screen.queryByRole("checkbox", { name: "Existente" })).toBeNull();
    expect(screen.queryByTestId("legenda-traco-EXECUTADO")).toBeNull();
    cleanup();
    montar({ inicial: { ...T1, greide: { PLANEJADO: [], EXECUTADO: [ponto(20, 100, null, null)] } } });
    expect(screen.queryByRole("checkbox", { name: "Planejado" })).toBeNull();
    expect(screen.getByRole("checkbox", { name: "Executado" })).toBeInTheDocument();
    cleanup();
    montar({ inicial: { ...T1, greide: { PLANEJADO: T1.greide.PLANEJADO, EXECUTADO: [ponto(20, 100, null, null)] } } });
    for (const nome of ["Planejado", "Executado"]) expect(screen.getByRole("checkbox", { name: nome })).toBeInTheDocument();
  });

  it("cada cenário tem traço próprio, não só cor", () => {
    montar({ inicial: { ...T1, greide: { PLANEJADO: T1.greide.PLANEJADO, EXECUTADO: [ponto(20, 100, null, null)] } } });
    const traco = (c: string) => screen.getByTestId(`legenda-traco-${c}`).getAttribute("stroke-dasharray") ?? "solido";
    expect(new Set([traco("PLANEJADO"), traco("EXECUTADO")]).size).toBe(2);
  });

  it("o seletor da tabela mantém os dois cenários e não tem Existente", () => {
    montar();
    expect(screen.getByRole("radio", { name: "Planejado" })).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: "Executado" })).toBeInTheDocument();
    expect(screen.queryByRole("radio", { name: "Existente" })).toBeNull();
  });

  it("a tabela mostra km, cota, curva e as rampas em pt-BR; o primeiro ponto não tem entrada e o último não tem saída", () => {
    montar();
    const tabela = screen.getByRole("table", { name: /pontos do greide.*planejado/i });
    const linhas = within(tabela).getAllByRole("row").slice(1);
    expect(linhas).toHaveLength(3);
    const celulas = (i: number) => within(linhas[i]).getAllByRole("cell").map((c) => c.textContent);
    expect(celulas(0)).toEqual(["20,000", "100,000", "0", "—", "0,5"]);
    expect(celulas(1)).toEqual(["20,200", "101,000", "40", "0,5", "0,3"]);
    expect(celulas(2)).toEqual(["20,400", "101,500", "0", "0,3", "—"]);
  });

  it("passar o mouse ou focar num ponto mostra km, cota, rampas e comprimento da curva", () => {
    montar();
    const ponto2 = screen.getByRole("button", { name: /Planejado, km 20,200/ });
    fireEvent.focus(ponto2);
    const leitura = screen.getByTestId("ponto-ativo");
    expect(leitura).toHaveTextContent("km 20,200");
    expect(leitura).toHaveTextContent("cota 101,000 m");
    expect(leitura).toHaveTextContent("rampa de entrada 0,5%");
    expect(leitura).toHaveTextContent("rampa de saída 0,3%");
    expect(leitura).toHaveTextContent("curva de 40 m");
    fireEvent.blur(ponto2);
    fireEvent.mouseEnter(screen.getByRole("button", { name: /Planejado, km 20,000/ }));
    expect(screen.getByTestId("ponto-ativo")).toHaveTextContent("km 20,000");
  });

  it("trecho sem cota dos marcos: diz isso, e a tabela do relevo estimado some", () => {
    montar({ inicial: { ...T1, terreno: [] } });
    expect(screen.getByText(/sem cota dos marcos neste trecho/i)).toBeInTheDocument();
  });

  it("cenário da tabela sem ponto de projeto: diz isso", () => {
    montar();
    fireEvent.click(screen.getByRole("radio", { name: "Executado" }));
    expect(screen.getByText(/sem ponto de projeto no cenário executado/i)).toBeInTheDocument();
  });

  it("alternativa acessível: o relevo estimado pelos marcos também vem em tabela", () => {
    montar();
    expect(screen.getByTestId("legenda-marcos").textContent).toBe("Relevo estimado (marcos): cota estimada de cada marco.");
    const tabela = screen.getByRole("table", { name: /relevo estimado \(marcos\)/i });
    expect(within(tabela).getAllByRole("row")).toHaveLength(4);
  });
});

describe("PerfilRodovia: marcos no mesmo ponto", () => {
  const FORA = [{ kmSnv: 20.4, kmMarcoUsado: 1.2, kmMarcoFora: 1.25, cotaFora: 150 }];

  it("com marcos deixados de fora: aviso informativo (texto, não só cor) com km SNV, marco usado e marco de fora com a cota", () => {
    montar({ inicial: { ...T1, marcosFora: FORA } });
    const aviso = screen.getByTestId("aviso-marcos-fora");
    expect(aviso).toHaveAttribute("role", "note");
    expect(aviso).toHaveTextContent(/aviso/i);
    expect(aviso).toHaveTextContent("km SNV 20,400");
    expect(aviso).toHaveTextContent("marco usado: km 1,200");
    expect(aviso).toHaveTextContent("marco de fora: km 1,250, cota 150,000 m");
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("uma linha por marco deixado de fora", () => {
    montar({ inicial: { ...T1, marcosFora: [...FORA, { kmSnv: 20.4, kmMarcoUsado: 1.2, kmMarcoFora: 1.3, cotaFora: 151 }] } });
    expect(within(screen.getByTestId("aviso-marcos-fora")).getAllByRole("listitem")).toHaveLength(2);
  });

  it("sem linhas ou sem o campo: nenhum aviso", () => {
    const { unmount } = montar({ inicial: { ...T1, marcosFora: [] } });
    expect(screen.queryByTestId("aviso-marcos-fora")).toBeNull();
    unmount();
    montar();
    expect(screen.queryByTestId("aviso-marcos-fora")).toBeNull();
  });
});

describe("PerfilRodovia: um trecho por vez, com carga antecipada", () => {
  it("abre no trecho dado e carrega em segundo plano só o vizinho que falta", async () => {
    montar();
    await waitFor(() => expect(h.carregar).toHaveBeenCalledTimes(1));
    expect(h.carregar).toHaveBeenCalledWith(EIXO, "999BBA0020");
  });

  it("trocar para o seguinte é imediato (já carregado) e não relê o que está em memória", async () => {
    montar();
    await waitFor(() => expect(h.carregar).toHaveBeenCalledTimes(1));
    await act(async () => {}); // deixa a leitura em segundo plano terminar e entrar na memória
    fireEvent.click(screen.getByRole("button", { name: "Próximo trecho" }));
    expect(screen.getByRole("combobox", { name: "Trecho SNV" })).toHaveValue("999BBA0020");
    expect(screen.queryByText(/carregando/i)).toBeNull();
    expect(screen.getByRole("group", { name: /perfil longitudinal/i })).toHaveAccessibleName(/999BBA0020/);
    expect(h.carregar).toHaveBeenCalledTimes(1);
  });

  it("primeiro trecho não tem anterior; último não tem seguinte", async () => {
    montar();
    expect(screen.getByRole("button", { name: "Trecho anterior" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Próximo trecho" }));
    expect(screen.getByRole("button", { name: "Próximo trecho" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Trecho anterior" })).toBeEnabled();
  });

  it("a lista de trechos escolhe qualquer um", async () => {
    montar();
    fireEvent.change(screen.getByRole("combobox", { name: "Trecho SNV" }), { target: { value: "999BBA0020" } });
    await waitFor(() => expect(screen.getByRole("group", { name: /perfil longitudinal/i })).toHaveAccessibleName(/999BBA0020/));
  });

  it("sem dado em memória: mostra carregando e depois o desenho", async () => {
    montar({ inicial: null });
    expect(screen.getByText(/carregando/i)).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole("group", { name: /perfil longitudinal/i })).toBeInTheDocument());
    expect(h.carregar).toHaveBeenCalledWith(EIXO, "999BBA0010");
  });

  it("falha de carga: mostra o erro com o que fazer e tenta de novo pelo botão", async () => {
    h.carregar.mockReset().mockResolvedValueOnce({ ok: false, error: "Não foi possível ler este trecho." });
    h.carregar.mockResolvedValue({ ok: true, dados: T1 });
    montar({ inicial: null });
    const alerta = await screen.findByRole("alert");
    expect(alerta).toHaveTextContent(/não foi possível ler/i);
    fireEvent.click(screen.getByRole("button", { name: "Tentar de novo" }));
    await waitFor(() => expect(screen.getByRole("group", { name: /perfil longitudinal/i })).toBeInTheDocument());
  });
});

describe("PerfilRodovia: etiqueta de obra na tabela do terreno", () => {
  const obra = (tipo: string, kmInicial: number, kmFinal: number) => ({ kmInicial, kmFinal, nome: "Obra Exemplo", tipo, extensaoM: 100 });
  const linhas = () => within(screen.getByRole("table", { name: "Relevo estimado (marcos)" })).getAllByRole("row").slice(1);

  it("ponte e viaduto marcam a linha com texto; passarela e linha fora não", () => {
    const dados: DadosTrecho = {
      ...T1,
      obras: [obra("ponte", 20.15, 20.25), obra("viaduto", 20.4, 20.4), obra("passarela", 20, 20)],
    };
    montar({ inicial: dados });
    const [l1, l2, l3] = linhas();
    expect(within(l1).queryByText(/^(Ponte|Viaduto)$/)).toBeNull();
    expect(within(l2).getByText("Ponte")).toBeInTheDocument();
    expect(within(l3).getByText("Viaduto")).toBeInTheDocument();
  });

  it("a etiqueta fica na mesma célula da cota; não existe coluna Obra", () => {
    montar({ inicial: { ...T1, obras: [obra("ponte", 20.15, 20.25)] } });
    const tabela = screen.getByRole("table", { name: "Relevo estimado (marcos)" });
    expect(within(tabela).queryByRole("columnheader", { name: "Obra" })).toBeNull();
    expect(within(tabela).getAllByRole("columnheader")).toHaveLength(2);
    const [, l2] = linhas();
    const celulas = within(l2).getAllByRole("cell");
    expect(celulas).toHaveLength(2);
    expect(within(celulas[1]).getByText("Ponte")).toBeInTheDocument();
  });

  it("a linha da ponte mostra o nome da obra em texto secundário truncado, ao lado da etiqueta", () => {
    montar({ inicial: { ...T1, obras: [{ ...obra("ponte", 20.15, 20.25), nome: "Ponte do Rio Claro" }] } });
    const [, l2] = linhas();
    const nome = within(l2).getByText("Ponte do Rio Claro");
    expect(nome.className).toContain("truncate");
    expect(nome.className).toContain("text-lichen");
    expect(within(l2).getByText("Ponte")).toBeInTheDocument();
    // a passarela não marca a linha, então não há nome
    cleanup();
    montar({ inicial: { ...T1, obras: [{ ...obra("passarela", 20.15, 20.25), nome: "Passarela do Bairro" }] } });
    expect(screen.queryByText("Passarela do Bairro")).toBeNull();
  });

  it("legenda abaixo do gráfico: só os tipos que existem no trecho", () => {
    montar({ inicial: { ...T1, obras: [obra("ponte", 20.15, 20.25)] } });
    const leg = screen.getByTestId("legenda-obras");
    expect(leg).toHaveTextContent("Ponte ou viaduto");
    expect(leg).not.toHaveTextContent("Passarela");
    const dados = { ...T1, obras: [obra("viaduto", 20.15, 20.25), obra("passarela", 20.3, 20.35)] };
    cleanup();
    montar({ inicial: dados });
    const leg2 = screen.getByTestId("legenda-obras");
    expect(leg2).toHaveTextContent("Ponte ou viaduto");
    expect(leg2).toHaveTextContent("Passarela");
    expect(leg2.querySelector('rect[stroke-dasharray]')).not.toBeNull();
  });

  it("lista das obras do trecho abaixo do gráfico: tipo, nome, km e extensão; passarela sem nome e sem extensão também", () => {
    montar({
      inicial: {
        ...T1,
        obras: [
          { ...obra("ponte", 20.15, 20.25), nome: "Ponte teste", extensaoM: 100 },
          { ...obra("passarela", 20.3, 20.32), nome: "", extensaoM: null },
        ],
      },
    });
    const itens = within(screen.getByTestId("lista-obras-trecho")).getAllByRole("listitem");
    expect(itens).toHaveLength(2);
    expect(itens[0]).toHaveTextContent("Ponte");
    expect(itens[0]).toHaveTextContent("Ponte teste");
    expect(itens[0]).toHaveTextContent("km 20,150 a 20,250");
    expect(itens[0]).toHaveTextContent("100 m");
    expect(itens[1]).toHaveTextContent("Passarela");
    expect(itens[1]).toHaveTextContent("Sem nome");
  });

  it("sem obra: sem lista e sem nota do terreno tracejado", () => {
    montar();
    expect(screen.queryByTestId("lista-obras-trecho")).toBeNull();
    expect(screen.queryByTestId("nota-terreno-sob-obra")).toBeNull();
  });

  it("nota do terreno tracejado só com topografia e ponte ou viaduto no trecho", () => {
    const topografia = [{ km: 20, cota: 100 }, { km: 20.4, cota: 101 }];
    montar({ inicial: { ...T1, topografia, obras: [obra("ponte", 20.15, 20.25)] } });
    expect(screen.getByTestId("nota-terreno-sob-obra")).toHaveTextContent("Sob ponte ou viaduto, o levantamento passou sobre a obra.");
    cleanup();
    montar({ inicial: { ...T1, topografia, obras: [obra("passarela", 20.15, 20.25)] } });
    expect(screen.queryByTestId("nota-terreno-sob-obra")).toBeNull();
  });

  it("sem obra no trecho: nenhuma legenda de obra", () => {
    montar();
    expect(screen.queryByTestId("legenda-obras")).toBeNull();
  });

  it("aviso de arrastar só abaixo de lg, com a sombra da borda", () => {
    montar();
    const aviso = screen.getByText("Arraste para ver o trecho inteiro");
    expect(aviso.className).toContain("lg:hidden");
    expect(screen.getByTestId("sombra-rolagem")).toHaveAttribute("aria-hidden", "true");
    expect(screen.getByTestId("sombra-rolagem").className).toContain("lg:hidden");
  });

  it("sem obras: nenhuma etiqueta e a tabela segue com as colunas de sempre", () => {
    montar();
    expect(within(screen.getByRole("table", { name: "Relevo estimado (marcos)" })).queryByText(/^(Ponte|Viaduto)$/)).toBeNull();
  });
});

describe("PerfilRodovia: permissão de edição", () => {
  it("leitor e contratada: nenhum controle de edição", () => {
    montar({ podeEditar: false });
    expect(screen.queryByRole("button", { name: /incluir ou alterar ponto/i })).toBeNull();
    expect(screen.queryByRole("button", { name: /colar da planilha/i })).toBeNull();
    expect(screen.queryByRole("button", { name: /remover/i })).toBeNull();
    expect(screen.queryByRole("columnheader", { name: /ação/i })).toBeNull();
  });

  it("administrador vê os controles", () => {
    montar({ podeEditar: true });
    expect(screen.getByRole("button", { name: /incluir ou alterar ponto/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /colar da planilha/i })).toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: /^Remover ponto do km/ })).toHaveLength(3);
  });
});

describe("PerfilRodovia: edição pelo administrador", () => {
  const abrirDigitar = () => {
    fireEvent.click(screen.getByRole("button", { name: /incluir ou alterar ponto/i }));
    return screen.getByRole("dialog");
  };

  it("digitar um ponto: grava com a justificativa e atualiza a tabela com o que o banco devolveu", async () => {
    h.gravar.mockResolvedValue({
      ok: true,
      mensagem: "Gravado: 1 incluídos, 0 alterados, 0 sem mudança.",
      pontos: [...T1.greide.PLANEJADO, ponto(20.3, 101.2, 0.3, null)].map((p, i, l) =>
        i === 2 ? { ...p, rampa_saida_pct: 0.2 } : i === 3 ? { ...p, rampa_entrada_pct: 0.2 } : p
      ),
    });
    montar({ podeEditar: true });
    fireEvent.click(screen.getByRole("radio", { name: "Planejado" }));
    const d = within(abrirDigitar());
    fireEvent.change(d.getByLabelText("Km"), { target: { value: "20,3" } });
    fireEvent.change(d.getByLabelText("Cota (m)"), { target: { value: "101,2" } });
    fireEvent.change(d.getByLabelText(/Por que esta alteração/), { target: { value: "revisão B do projeto" } });
    fireEvent.click(d.getByRole("button", { name: "Gravar" }));
    await waitFor(() => expect(h.gravar).toHaveBeenCalledTimes(1));
    expect(h.gravar).toHaveBeenCalledWith({
      eixoId: EIXO,
      trecho: "999BBA0010",
      cenario: "PLANEJADO",
      pontos: [{ km: 20.3, cota: 101.2, comp_curva_m: 0 }],
      justificativa: "revisão B do projeto",
    });
    expect(await screen.findByText("Gravado: 1 incluídos, 0 alterados, 0 sem mudança.")).toBeInTheDocument();
    const tabela = screen.getByRole("table", { name: /pontos do greide.*planejado/i });
    expect(within(tabela).getAllByRole("row")).toHaveLength(5);
    expect(within(tabela).getByText("20,300")).toBeInTheDocument();
  });

  it("gravar sem justificativa não chama o banco e diz o que fazer", () => {
    montar({ podeEditar: true });
    const d = within(abrirDigitar());
    fireEvent.change(d.getByLabelText("Km"), { target: { value: "20,3" } });
    fireEvent.change(d.getByLabelText("Cota (m)"), { target: { value: "101" } });
    fireEvent.click(d.getByRole("button", { name: "Gravar" }));
    expect(h.gravar).not.toHaveBeenCalled();
    expect(d.getByRole("alert")).toHaveTextContent(/por que esta alteração|justificativa/i);
  });

  it("km ou cota que não é número não chama o banco", () => {
    montar({ podeEditar: true });
    const d = within(abrirDigitar());
    fireEvent.change(d.getByLabelText("Km"), { target: { value: "abc" } });
    fireEvent.change(d.getByLabelText("Cota (m)"), { target: { value: "101" } });
    fireEvent.change(d.getByLabelText(/Por que esta alteração/), { target: { value: "revisão B do projeto" } });
    fireEvent.click(d.getByRole("button", { name: "Gravar" }));
    expect(h.gravar).not.toHaveBeenCalled();
    expect(d.getByRole("alert")).toHaveTextContent(/km/i);
  });

  const abrirColar = () => {
    fireEvent.click(screen.getByRole("button", { name: /colar da planilha/i }));
    return within(screen.getByRole("dialog"));
  };
  const colar = (d: ReturnType<typeof abrirColar>, texto: string) =>
    fireEvent.change(d.getByLabelText(/Linhas copiadas da planilha/), { target: { value: texto } });

  it("colar com linha errada: a conferência mostra o motivo, diz quantas corrigir e o botão fica indisponível", () => {
    montar({ podeEditar: true });
    const d = abrirColar();
    colar(d, "20,0\t100\n20,2\t\n20,4\t101");
    expect(d.getByText("cota ausente")).toBeInTheDocument();
    expect(d.getByTestId("colagem-resumo")).toHaveTextContent("Corrija 1 linha antes de gravar.");
    expect(d.getByRole("button", { name: "Gravar" })).toBeDisabled();
  });

  it("colar linhas boas: conferência sem erro e grava o lote inteiro, com uma justificativa", async () => {
    h.gravar.mockResolvedValue({
      ok: true,
      mensagem: "Gravado: 3 incluídos, 0 alterados, 0 sem mudança.",
      pontos: [ponto(20, 100, null, 0.5), ponto(20.2, 101, 0.5, 0.3), ponto(20.4, 101.5, 0.3, null)],
    });
    montar({ podeEditar: true });
    const d = abrirColar();
    colar(d, "km\tcota\tcurva\n20,0\t100\t0\n20,2\t101\t0\n20,4\t101,5\t0");
    expect(d.getByTestId("colagem-resumo")).toHaveTextContent("3 linhas lidas, nenhuma com problema.");
    fireEvent.change(d.getByLabelText(/Por que esta alteração/), { target: { value: "carga do projeto executivo" } });
    fireEvent.click(d.getByRole("button", { name: "Gravar" }));
    await waitFor(() => expect(h.gravar).toHaveBeenCalledTimes(1));
    expect(h.gravar.mock.calls[0][0]).toMatchObject({
      cenario: "PLANEJADO",
      trecho: "999BBA0010",
      justificativa: "carga do projeto executivo",
      pontos: [
        { km: 20, cota: 100, comp_curva_m: 0 },
        { km: 20.2, cota: 101, comp_curva_m: 0 },
        { km: 20.4, cota: 101.5, comp_curva_m: 0 },
      ],
    });
    expect(await screen.findByText("Gravado: 3 incluídos, 0 alterados, 0 sem mudança.")).toBeInTheDocument();
  });

  it("colar sem justificativa não chama o banco", () => {
    montar({ podeEditar: true });
    const d = abrirColar();
    colar(d, "20,0\t100");
    fireEvent.click(d.getByRole("button", { name: "Gravar" }));
    expect(h.gravar).not.toHaveBeenCalled();
    expect(d.getByRole("alert")).toHaveTextContent(/justificativa|por que/i);
  });

  it("banco recusa o lote: mostra os motivos linha a linha e a tabela não muda", async () => {
    h.gravar.mockResolvedValue({
      ok: false,
      error: "O banco recusou 1 linha(s) e nada foi gravado. Corrija e grave de novo.",
      linhas: [{ linha: 2, motivo: "km fora do trecho (20,000 a 20,400)" }],
    });
    montar({ podeEditar: true });
    const antes = within(screen.getByRole("table", { name: /pontos do greide/i })).getAllByRole("row").length;
    const d = abrirColar();
    colar(d, "20,0\t100\n20,3\t101");
    fireEvent.change(d.getByLabelText(/Por que esta alteração/), { target: { value: "carga do projeto executivo" } });
    fireEvent.click(d.getByRole("button", { name: "Gravar" }));
    expect(await d.findByText("km fora do trecho (20,000 a 20,400)")).toBeInTheDocument();
    expect(d.getByRole("alert")).toHaveTextContent(/nada foi gravado/i);
    // com o painel aberto o fundo fica escondido para leitor de tela (aria-hidden), por isso `hidden: true`
    expect(within(screen.getByRole("table", { name: /pontos do greide/i, hidden: true })).getAllByRole("row", { hidden: true })).toHaveLength(antes);
  });

  it("remover: pede a justificativa, chama o banco e atualiza com o retorno", async () => {
    h.remover.mockResolvedValue({
      ok: true,
      mensagem: "Removido: ponto do km 20,200.",
      pontos: [ponto(20, 100, null, 0.3), ponto(20.4, 101.5, 0.3, null)],
    });
    montar({ podeEditar: true });
    fireEvent.click(screen.getByRole("radio", { name: "Planejado" }));
    fireEvent.click(screen.getByRole("button", { name: "Remover ponto do km 20,200" }));
    const dialogo = within(screen.getByRole("dialog"));
    fireEvent.change(dialogo.getByLabelText(/Por que esta alteração/), { target: { value: "ponto lançado por engano" } });
    fireEvent.click(dialogo.getByRole("button", { name: "Remover" }));
    await waitFor(() => expect(h.remover).toHaveBeenCalledTimes(1));
    expect(h.remover).toHaveBeenCalledWith({
      eixoId: EIXO,
      trecho: "999BBA0010",
      cenario: "PLANEJADO",
      km: 20.2,
      justificativa: "ponto lançado por engano",
    });
    expect(await screen.findByText("Removido: ponto do km 20,200.")).toBeInTheDocument();
    expect(within(screen.getByRole("table", { name: /pontos do greide/i })).getAllByRole("row")).toHaveLength(3);
  });
});
