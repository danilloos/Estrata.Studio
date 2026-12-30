import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, cleanup, render, screen, fireEvent, waitFor, within } from "@testing-library/react";
import type { DadosIntervalo, PontoProjetoIntervalo, PontoTerrenoIntervalo } from "@/lib/domain/cadastro/perfil_intervalo";

const h = vi.hoisted(() => ({
  gravar: vi.fn(),
  remover: vi.fn(),
  refresh: vi.fn(),
}));
vi.mock("@/lib/cadastro/greide/actions", () => ({
  carregarTrechoAction: vi.fn(),
  gravarGreideAction: h.gravar,
  removerPontoGreideAction: h.remover,
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: h.refresh }) }));

import { PerfilRodovia } from "../PerfilRodovia";

const EIXO = "44444444-4444-4444-4444-444444444444";

const terr = (km: number, cota: number, trecho = "999BBA0010"): PontoTerrenoIntervalo => ({ km, cota, trecho, kmSnv: km - 10 });
const proj = (km: number, cota: number, comp = 0, ent: number | null = null, sai: number | null = null, trecho = "999BBA0010"): PontoProjetoIntervalo => ({
  km,
  cota,
  trecho,
  kmSnv: km - 10,
  comp_curva_m: comp,
  rampa_entrada_pct: ent,
  rampa_saida_pct: sai,
});

// terreno de 100 em 100 m; o projeto cruza o terreno (aterro no começo, corte no meio)
const BASE: DadosIntervalo = {
  de: 20,
  ate: 20.4,
  trechos: [{ trecho: "999BBA0010", kmSnvIni: 10, kmSnvFim: 10.4 }],
  terreno: [terr(20, 100), terr(20.1, 101), terr(20.2, 102), terr(20.3, 101), terr(20.4, 100)],
  projeto: [proj(20, 101, 0, null, 0.5), proj(20.2, 101, 40, 0.5, 0.3), proj(20.4, 101.5, 0, 0.3, null)],
  obras: [],
  marcosFora: [],
  terrenoDesatualizados: 0,
  datums: [],
};

function montar(opcoes: { podeEditar?: boolean; intervalo?: Partial<DadosIntervalo> } = {}) {
  return render(<PerfilRodovia eixoId={EIXO} intervalo={{ ...BASE, ...opcoes.intervalo }} podeEditar={opcoes.podeEditar ?? false} estrutura={{ ok: true, dados: { grupos: [], codigos: {}, semFuncao: [], semEstado: [] } }} />);
}

beforeEach(() => {
  h.gravar.mockReset();
  h.remover.mockReset();
  h.refresh.mockReset();
});

describe("PerfilRodovia: desenho e leitura", () => {
  it("o terreno primitivo é a base: série sempre presente, sem caixa para desligar e sem relevo estimado", () => {
    montar();
    expect(screen.getByTestId("serie-topografia")).toBeInTheDocument();
    expect(screen.queryByRole("checkbox", { name: /terreno/i })).toBeNull();
    expect(screen.queryByText(/relevo estimado/i)).toBeNull();
    expect(screen.queryByTestId("serie-terreno")).toBeNull();
  });

  it("não há Planejado, Executado nem abas de cenário na tela", () => {
    montar();
    expect(screen.queryByText(/planejado/i)).toBeNull();
    expect(screen.queryByText(/executado/i)).toBeNull();
    expect(screen.queryByRole("radio", { name: /planejado|executado/i })).toBeNull();
  });

  it("o desenho tem título com o intervalo, descrição e o eixo X em km do marco", () => {
    montar();
    const svg = screen.getByRole("group", { name: /perfil longitudinal/i });
    expect(svg).toHaveAccessibleName("Perfil longitudinal, km 20,000 a 20,400");
    expect(svg).toHaveAccessibleDescription(/cota/i);
    expect(within(svg as unknown as HTMLElement).getByText("Km do marco")).toBeInTheDocument();
  });

  it("legenda: caixas Projeto a executar e Corte e aterro, ligadas, na cor de destaque do sistema", () => {
    montar();
    for (const nome of ["Projeto a executar", "Corte e aterro"]) {
      const c = screen.getByRole("checkbox", { name: nome });
      expect(c).toBeChecked();
      expect(c.className).toMatch(/accent-accent-500/);
    }
  });

  it("desligar o projeto tira linha e faixas; ligar de novo devolve", () => {
    montar();
    const caixa = screen.getByRole("checkbox", { name: "Projeto a executar" });
    expect(screen.getByTestId("serie-projeto")).toBeInTheDocument();
    fireEvent.click(caixa);
    expect(screen.queryByTestId("serie-projeto")).toBeNull();
    expect(screen.queryByTestId("faixa-corte")).toBeNull();
    expect(screen.queryByTestId("faixa-aterro")).toBeNull();
    fireEvent.click(caixa);
    expect(screen.getByTestId("serie-projeto")).toBeInTheDocument();
  });

  it("corte e aterro: faixas entre as duas linhas; desligar a caixa tira só as faixas", () => {
    montar();
    expect(screen.getByTestId("faixa-corte")).toBeInTheDocument();
    expect(screen.getByTestId("faixa-aterro")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("checkbox", { name: "Corte e aterro" }));
    expect(screen.queryByTestId("faixa-corte")).toBeNull();
    expect(screen.queryByTestId("faixa-aterro")).toBeNull();
    expect(screen.getByTestId("serie-projeto")).toBeInTheDocument();
  });

  it("sem projeto: sem caixas de projeto, de corte e aterro, nem linha", () => {
    montar({ intervalo: { projeto: [] } });
    expect(screen.queryByRole("checkbox", { name: "Projeto a executar" })).toBeNull();
    expect(screen.queryByRole("checkbox", { name: "Corte e aterro" })).toBeNull();
    expect(screen.queryByTestId("serie-projeto")).toBeNull();
  });

  it("as caixas são nativas, focáveis, com alvo de 44 px", () => {
    montar();
    for (const nome of ["Projeto a executar", "Corte e aterro"]) {
      const c = screen.getByRole("checkbox", { name: nome });
      expect(c).toHaveAttribute("type", "checkbox");
      c.focus();
      expect(c).toHaveFocus();
      expect(c.closest("label")?.className).toMatch(/min-h-\[44px\]/);
    }
  });

  it("exagero vertical: controle único Automático / 10x, com a frase do exagero em uso", () => {
    montar();
    expect(screen.queryByRole("checkbox", { name: /exagero/i })).toBeNull();
    expect(screen.getByRole("radio", { name: "Automático" })).toBeChecked();
    expect(screen.getByTestId("exagero-vertical").textContent).toMatch(/^Exagero vertical: \d+(,\d)?x \(automático\)$/);
    fireEvent.click(screen.getByRole("radio", { name: "10x" }));
    expect(screen.getByTestId("exagero-vertical").textContent).toBe("Exagero vertical: 10x");
    fireEvent.click(screen.getByRole("radio", { name: "Automático" }));
    expect(screen.getByTestId("exagero-vertical").textContent).toMatch(/automático/);
  });

  it("rótulo do eixo de cota: altitude elipsoidal só com o datum elipsoidal; outro valor aparece como gravado", () => {
    const { unmount } = montar({ intervalo: { datums: ["elipsoidal"] } });
    expect(screen.getByText("Cota (m), altitude elipsoidal")).toBeInTheDocument();
    unmount();
    const r = montar({ intervalo: { datums: ["ortometrico"] } });
    expect(r.container.textContent).not.toContain("altitude elipsoidal");
    expect(screen.getByText("Cota (m), ortometrico")).toBeInTheDocument();
    r.unmount();
    montar();
    expect(screen.getByText("Cota (m)", { selector: "svg text" })).toBeInTheDocument();
  });

  it("passar o mouse ou focar num ponto do projeto mostra km, cota, rampas e curva", () => {
    montar();
    const p2 = screen.getByRole("button", { name: /Projeto a executar, km 20,200/ });
    fireEvent.focus(p2);
    const leitura = screen.getByTestId("ponto-ativo");
    expect(leitura).toHaveTextContent("Projeto a executar: km 20,200");
    expect(leitura).toHaveTextContent("cota 101,000 m");
    expect(leitura).toHaveTextContent("rampa de entrada 0,5%");
    expect(leitura).toHaveTextContent("rampa de saída 0,3%");
    expect(leitura).toHaveTextContent("curva de 40 m");
    fireEvent.blur(p2);
    fireEvent.mouseEnter(screen.getByRole("button", { name: /Projeto a executar, km 20,000/ }));
    expect(screen.getByTestId("ponto-ativo")).toHaveTextContent("km 20,000");
  });

  it("a dica troca por tipo de aparelho, só por CSS: toque no celular, mouse no computador", () => {
    montar();
    const dica = screen.getByTestId("dica-ponto");
    const toque = within(dica).getByText(/^Toque num ponto/);
    const mouse = within(dica).getByText(/^Passe o mouse ou foque/);
    expect(toque.className).toContain("hidden");
    expect(toque.className).toMatch(/pointer:coarse/);
    expect(mouse.className).toMatch(/pointer:coarse/);
  });

  it("sem terreno e sem projeto: diz isso", () => {
    montar({ intervalo: { terreno: [], projeto: [] } });
    expect(screen.getByText(/ainda não tem terreno nem ponto de projeto/i)).toBeInTheDocument();
  });
});

describe("PerfilRodovia: largura pelo contêiner e celular", () => {
  const original = globalThis.ResizeObserver;
  let avisar: (largura: number) => void;

  beforeEach(() => {
    class Falso {
      constructor(cb: ResizeObserverCallback) {
        avisar = (largura) => cb([{ contentRect: { width: largura } } as ResizeObserverEntry], this as unknown as ResizeObserver);
      }
      observe() {}
      unobserve() {}
      disconnect() {}
    }
    globalThis.ResizeObserver = Falso as unknown as typeof ResizeObserver;
  });
  afterEach(() => {
    globalThis.ResizeObserver = original;
  });

  it("no servidor e antes da medida o desenho tem 960; depois acompanha a largura do contêiner", () => {
    montar();
    const svg = () => screen.getByRole("group", { name: /perfil longitudinal/i });
    expect(svg().getAttribute("viewBox")?.split(" ")[2]).toBe("960");
    act(() => avisar(390));
    expect(svg().getAttribute("viewBox")?.split(" ")[2]).toBe("390");
  });

  it("sem largura mínima, sem rolagem lateral, sem aviso de arrastar nem sombra de rolagem", () => {
    const { container } = montar();
    expect(container.innerHTML).not.toContain("min-w-[640px]");
    expect(container.querySelector(".overflow-x-auto svg")).toBeNull();
    expect(screen.queryByText(/arraste para ver/i)).toBeNull();
    expect(screen.queryByTestId("sombra-rolagem")).toBeNull();
  });

  it("todo texto do gráfico tem 12 px ou mais", () => {
    montar();
    const svg = screen.getByRole("group", { name: /perfil longitudinal/i });
    const tamanhos = [...svg.querySelectorAll("text, g[font-size]")].map((e) => Number(e.getAttribute("font-size") ?? e.closest("[font-size]")?.getAttribute("font-size")));
    expect(tamanhos.length).toBeGreaterThan(0);
    for (const t of tamanhos) expect(t).toBeGreaterThanOrEqual(12);
  });

  it("nada anima na entrada e nenhuma transição usa transition-all", () => {
    const { container } = montar({ intervalo: { obras: [{ kmInicial: 20.1, kmFinal: 20.2, nome: "X", tipo: "ponte", extensaoM: 100 }] } });
    expect(container.innerHTML).not.toContain("transition-all");
    expect(container.innerHTML).not.toMatch(/animate-|fade-in|slide-in/);
  });
});

describe("PerfilRodovia: avisos", () => {
  const FORA = [{ trecho: "999BBA0010", kmSnv: 10.4, kmMarcoUsado: 1.2, kmMarcoFora: 20.25, cotaFora: 150 }];

  it("marcos no mesmo ponto: aviso informativo com km SNV, marco usado e marco de fora com a cota", () => {
    montar({ intervalo: { marcosFora: FORA } });
    const aviso = screen.getByTestId("aviso-marcos-fora");
    expect(aviso).toHaveAttribute("role", "note");
    expect(aviso).toHaveTextContent(/aviso/i);
    expect(aviso).toHaveTextContent("km SNV 10,400");
    expect(aviso).toHaveTextContent("marco usado: km 1,200");
    expect(aviso).toHaveTextContent("marco de fora: km 20,250, cota 150,000 m");
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("sem marcos de fora: nenhum aviso", () => {
    montar();
    expect(screen.queryByTestId("aviso-marcos-fora")).toBeNull();
  });

  it("pontos aguardando recálculo: aviso curto, singular e plural", () => {
    const { unmount } = montar({ intervalo: { terrenoDesatualizados: 3 } });
    expect(screen.getByTestId("aviso-topografia-desatualizada")).toHaveTextContent("3 pontos de topografia aguardam recálculo");
    unmount();
    montar({ intervalo: { terrenoDesatualizados: 1 } });
    expect(screen.getByTestId("aviso-topografia-desatualizada")).toHaveTextContent("1 ponto de topografia aguarda recálculo");
  });

  it("nenhum aguardando: sem aviso", () => {
    montar();
    expect(screen.queryByTestId("aviso-topografia-desatualizada")).toBeNull();
  });
});

describe("PerfilRodovia: obras", () => {
  const obra = (tipo: string, kmInicial: number, kmFinal: number, nome = "Obra Exemplo", extensaoM: number | null = 100) => ({
    kmInicial,
    kmFinal,
    nome,
    tipo,
    extensaoM,
  });

  it("legenda das obras ACIMA do gráfico, só dos tipos que existem", () => {
    montar({ intervalo: { obras: [obra("ponte", 20.15, 20.25)] } });
    const leg = screen.getByTestId("legenda-obras");
    expect(leg).toHaveTextContent("Ponte ou viaduto");
    expect(leg).not.toHaveTextContent("Passarela");
    const svg = screen.getByRole("group", { name: /perfil longitudinal/i });
    expect(leg.compareDocumentPosition(svg) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    cleanup();
    montar({ intervalo: { obras: [obra("viaduto", 20.15, 20.25), obra("passarela", 20.3, 20.35)] } });
    const leg2 = screen.getByTestId("legenda-obras");
    expect(leg2).toHaveTextContent("Ponte ou viaduto");
    expect(leg2).toHaveTextContent("Passarela");
    expect(leg2.querySelector("rect[stroke-dasharray]")).not.toBeNull();
  });

  it("sem obra: nenhuma legenda, lista nem nota", () => {
    montar();
    expect(screen.queryByTestId("legenda-obras")).toBeNull();
    expect(screen.queryByTestId("lista-obras-trecho")).toBeNull();
    expect(screen.queryByTestId("nota-terreno-sob-obra")).toBeNull();
  });

  it("lista das obras abaixo do gráfico: tipo, nome, km e extensão; passarela sem nome e sem extensão também", () => {
    montar({ intervalo: { obras: [obra("ponte", 20.15, 20.25, "Ponte teste"), obra("passarela", 20.3, 20.32, "", null)] } });
    const itens = within(screen.getByTestId("lista-obras-trecho")).getAllByRole("listitem");
    expect(itens).toHaveLength(2);
    expect(itens[0]).toHaveTextContent("Ponte");
    expect(itens[0]).toHaveTextContent("Ponte teste");
    expect(itens[0]).toHaveTextContent("km 20,150 a 20,250");
    expect(itens[0]).toHaveTextContent("100 m");
    expect(itens[1]).toHaveTextContent("Passarela");
    expect(itens[1]).toHaveTextContent("Sem nome");
  });

  it("nota do terreno tracejado só com ponte ou viaduto no intervalo", () => {
    montar({ intervalo: { obras: [obra("ponte", 20.15, 20.25)] } });
    expect(screen.getByTestId("nota-terreno-sob-obra")).toHaveTextContent("Sob ponte ou viaduto, o levantamento passou sobre a obra.");
    cleanup();
    montar({ intervalo: { obras: [obra("passarela", 20.15, 20.25)] } });
    expect(screen.queryByTestId("nota-terreno-sob-obra")).toBeNull();
  });

  it("a tabela do terreno marca na linha sobre ponte ou viaduto o tipo e o nome; passarela não marca", () => {
    montar({ intervalo: { obras: [{ ...obra("ponte", 20.05, 20.15), nome: "Ponte do Rio Claro" }] } });
    const tabela = screen.getByRole("table", { name: /Topografia do intervalo/ });
    const linha = within(tabela).getByText("20,100").closest("tr") as HTMLElement;
    expect(within(linha).getByText("Ponte")).toBeInTheDocument();
    expect(within(linha).getByText("Ponte do Rio Claro")).toBeInTheDocument();
    cleanup();
    montar({ intervalo: { obras: [obra("passarela", 20.05, 20.15)] } });
    const tabelaSemObra = screen.getByRole("table", { name: /Topografia do intervalo/ });
    expect(within(tabelaSemObra).queryByText("Passarela")).toBeNull();
  });
});

describe("PerfilRodovia: tabelas", () => {
  it("tabela do projeto: km do marco, cota, curva, rampas e km SNV, em pt-BR", () => {
    montar();
    const tabela = screen.getByRole("table", { name: "Pontos do projeto a executar" });
    expect(within(tabela).getAllByRole("columnheader").map((c) => c.textContent)).toEqual([
      "Km",
      "Cota (m)",
      "Curva (m)",
      "Rampa de entrada (%)",
      "Rampa de saída (%)",
      "Km SNV",
    ]);
    const linhas = within(tabela).getAllByRole("row").slice(1);
    expect(linhas).toHaveLength(3);
    const celulas = (i: number) => within(linhas[i]).getAllByRole("cell").map((c) => c.textContent);
    expect(celulas(0)).toEqual(["20,000", "101,00", "0", "—", "0,50", "10,000"]);
    expect(celulas(1)).toEqual(["20,200", "101,00", "40", "0,50", "0,30", "10,200"]);
    expect(celulas(2)).toEqual(["20,400", "101,50", "0", "0,30", "—", "10,400"]);
  });

  it("a tabela do terreno ganha Projeto, Diferença e leitura quando há projeto na tela", () => {
    montar();
    const tabela = screen.getByRole("table", { name: /Topografia do intervalo/ });
    expect(within(tabela).getByRole("columnheader", { name: "Diferença (m)" })).toBeInTheDocument();
    expect(within(tabela).getAllByText("Corte").length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole("checkbox", { name: "Projeto a executar" }));
    expect(within(screen.getByRole("table", { name: /Topografia do intervalo/ })).queryByRole("columnheader", { name: "Projeto (m)" })).toBeNull();
  });

  it("sem projeto no intervalo: a tabela do projeto não aparece", () => {
    montar({ intervalo: { projeto: [] } });
    expect(screen.queryByRole("table", { name: "Pontos do projeto a executar" })).toBeNull();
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

  it("um trecho só: sem seletor de trecho; mais de um: seletor para escolher onde gravar", () => {
    const { unmount } = montar({ podeEditar: true });
    expect(screen.queryByRole("combobox", { name: /trecho/i })).toBeNull();
    unmount();
    montar({
      podeEditar: true,
      intervalo: {
        trechos: [
          { trecho: "999BBA0010", kmSnvIni: 10, kmSnvFim: 10.4 },
          { trecho: "999BBA0020", kmSnvIni: 0, kmSnvFim: 0.6 },
        ],
      },
    });
    expect(screen.getByRole("combobox", { name: "Trecho SNV para editar" })).toHaveValue("999BBA0010");
  });

  it("o seletor, sem edição, não existe nem com vários trechos", () => {
    montar({
      podeEditar: false,
      intervalo: {
        trechos: [
          { trecho: "999BBA0010", kmSnvIni: 10, kmSnvFim: 10.4 },
          { trecho: "999BBA0020", kmSnvIni: 0, kmSnvFim: 0.6 },
        ],
      },
    });
    expect(screen.queryByRole("combobox")).toBeNull();
  });
});

describe("PerfilRodovia: edição pelo administrador", () => {
  const abrirDigitar = () => {
    fireEvent.click(screen.getByRole("button", { name: /incluir ou alterar ponto/i }));
    return screen.getByRole("dialog");
  };

  it("digitar um ponto: grava como projeto a executar (PLANEJADO), com justificativa, e recarrega a tela", async () => {
    h.gravar.mockResolvedValue({
      ok: true,
      mensagem: "Gravado: 1 incluídos, 0 alterados, 0 sem mudança.",
      pontos: [],
    });
    montar({ podeEditar: true });
    const d = within(abrirDigitar());
    expect(screen.getByRole("dialog")).toHaveTextContent("projeto a executar");
    expect(screen.getByRole("dialog")).not.toHaveTextContent(/cenário/i);
    fireEvent.change(d.getByLabelText("Km"), { target: { value: "10,3" } });
    fireEvent.change(d.getByLabelText("Cota (m)"), { target: { value: "101,2" } });
    fireEvent.change(d.getByLabelText(/Por que esta alteração/), { target: { value: "revisão B do projeto" } });
    fireEvent.click(d.getByRole("button", { name: "Gravar" }));
    await waitFor(() => expect(h.gravar).toHaveBeenCalledTimes(1));
    expect(h.gravar).toHaveBeenCalledWith({
      eixoId: EIXO,
      trecho: "999BBA0010",
      cenario: "PLANEJADO",
      pontos: [{ km: 10.3, cota: 101.2, comp_curva_m: 0 }],
      justificativa: "revisão B do projeto",
    });
    expect(await screen.findByText("Gravado: 1 incluídos, 0 alterados, 0 sem mudança.")).toBeInTheDocument();
    expect(h.refresh).toHaveBeenCalledTimes(1);
  });

  it("gravar sem justificativa não chama o banco e diz o que fazer", () => {
    montar({ podeEditar: true });
    const d = within(abrirDigitar());
    fireEvent.change(d.getByLabelText("Km"), { target: { value: "10,3" } });
    fireEvent.change(d.getByLabelText("Cota (m)"), { target: { value: "101" } });
    fireEvent.click(d.getByRole("button", { name: "Gravar" }));
    expect(h.gravar).not.toHaveBeenCalled();
    expect(h.refresh).not.toHaveBeenCalled();
    expect(d.getByRole("alert")).toHaveTextContent(/por que esta alteração|justificativa/i);
  });

  const abrirColar = () => {
    fireEvent.click(screen.getByRole("button", { name: /colar da planilha/i }));
    return within(screen.getByRole("dialog"));
  };

  it("colar: o texto do painel diz projeto a executar", () => {
    montar({ podeEditar: true });
    abrirColar();
    expect(screen.getByRole("dialog")).toHaveTextContent("projeto a executar");
    expect(screen.getByRole("dialog")).not.toHaveTextContent(/cenário/i);
  });

  it("remover: pede a justificativa, chama o banco com o km SNV e o trecho do ponto e recarrega", async () => {
    h.remover.mockResolvedValue({ ok: true, mensagem: "Removido: ponto do km 10,200.", pontos: [] });
    montar({ podeEditar: true });
    fireEvent.click(screen.getByRole("button", { name: "Remover ponto do km 20,200" }));
    const dialogo = within(screen.getByRole("dialog"));
    fireEvent.change(dialogo.getByLabelText(/Por que esta alteração/), { target: { value: "ponto lançado por engano" } });
    fireEvent.click(dialogo.getByRole("button", { name: "Remover" }));
    await waitFor(() => expect(h.remover).toHaveBeenCalledTimes(1));
    expect(h.remover).toHaveBeenCalledWith({
      eixoId: EIXO,
      trecho: "999BBA0010",
      cenario: "PLANEJADO",
      km: 10.2,
      justificativa: "ponto lançado por engano",
    });
    expect(await screen.findByText("Removido: ponto do km 10,200.")).toBeInTheDocument();
    expect(h.refresh).toHaveBeenCalledTimes(1);
  });

  it("remover recusado pelo banco: mostra o erro e não recarrega", async () => {
    h.remover.mockResolvedValue({ ok: false, error: "Sem permissão." });
    montar({ podeEditar: true });
    fireEvent.click(screen.getByRole("button", { name: "Remover ponto do km 20,200" }));
    const dialogo = within(screen.getByRole("dialog"));
    fireEvent.change(dialogo.getByLabelText(/Por que esta alteração/), { target: { value: "ponto lançado por engano" } });
    fireEvent.click(dialogo.getByRole("button", { name: "Remover" }));
    await waitFor(() => expect(h.remover).toHaveBeenCalledTimes(1));
    expect(await dialogo.findByText("Sem permissão.")).toBeInTheDocument();
    expect(h.refresh).not.toHaveBeenCalled();
  });
});

describe("PerfilRodovia: terreno lido da superfície carregada", () => {
  const sup = (km: number, cota: number, quebraAntes = false): PontoTerrenoIntervalo => ({ km, cota, trecho: "superficie", kmSnv: km, ...(quebraAntes ? { quebraAntes } : {}) });
  const COM_SUPERFICIE: Partial<DadosIntervalo> = {
    terreno: [sup(20, 100), sup(20.02, 101), sup(20.1, 102, true), sup(20.12, 101)],
    terrenoSuperficie: { nome: "Terreno de teste", dtLevantamento: "2026-01-10", temLacuna: false },
  };

  it("sem superfície: a legenda segue 'Terreno primitivo' e não há aviso de lacuna nem de origem", () => {
    montar();
    const legenda = screen.getByTestId("legenda");
    expect(legenda).toHaveTextContent("Terreno primitivo");
    expect(legenda).not.toHaveTextContent(/levantamento de/i);
    expect(screen.queryByTestId("aviso-sem-medida")).toBeNull();
  });

  it("com superfície: a legenda diz a origem e a data do levantamento", () => {
    montar({ intervalo: COM_SUPERFICIE });
    const legenda = screen.getByTestId("legenda");
    expect(legenda).toHaveTextContent("Terreno medido — levantamento de 10/01/2026");
    expect(legenda).not.toHaveTextContent("Terreno primitivo");
  });

  it("com superfície sem data de levantamento: diz que o levantamento não tem data, sem inventar uma", () => {
    montar({ intervalo: { ...COM_SUPERFICIE, terrenoSuperficie: { nome: "X", dtLevantamento: null, temLacuna: false } } });
    expect(screen.getByTestId("legenda")).toHaveTextContent("Terreno medido — levantamento sem data");
  });

  it("o aviso 'sem medida a até 5 m do eixo' só aparece quando há lacuna, e fica na legenda", () => {
    const { unmount } = montar({ intervalo: COM_SUPERFICIE });
    expect(screen.queryByText("sem medida a até 5 m do eixo")).toBeNull();
    unmount();
    montar({ intervalo: { ...COM_SUPERFICIE, terrenoSuperficie: { nome: "Terreno de teste", dtLevantamento: "2026-01-10", temLacuna: true } } });
    expect(within(screen.getByTestId("legenda")).getByText("sem medida a até 5 m do eixo")).toBeInTheDocument();
  });

  it("a linha do terreno é interrompida onde o ponto traz quebraAntes, mesmo com os pontos a menos de 200 m", () => {
    const { container } = montar({ intervalo: COM_SUPERFICIE });
    const linhas = container.querySelectorAll('[data-testid="serie-topografia"] polyline:not([data-sob-obra])');
    expect(linhas).toHaveLength(2);
    expect(linhas[0].getAttribute("points")!.trim().split(" ")).toHaveLength(2);
    expect(linhas[1].getAttribute("points")!.trim().split(" ")).toHaveLength(2);
  });

  it("sem quebra os mesmos pontos formam uma linha só", () => {
    const { container } = montar({ intervalo: { ...COM_SUPERFICIE, terreno: [sup(20, 100), sup(20.02, 101), sup(20.1, 102), sup(20.12, 101)] } });
    expect(container.querySelectorAll('[data-testid="serie-topografia"] polyline:not([data-sob-obra])')).toHaveLength(1);
  });

  it("a planilha do terreno (formato da topografia por trecho SNV) não é oferecida para o terreno da superfície", () => {
    montar({ intervalo: COM_SUPERFICIE });
    expect(screen.queryByRole("button", { name: /baixar/i })).toBeNull();
  });

  it("leitura da superfície falhou: o terreno é o antigo e a legenda avisa, com role=status", () => {
    montar({ intervalo: { superficieAviso: "indisponivel" } });
    const aviso = within(screen.getByTestId("legenda")).getByTestId("aviso-superficie-indisponivel");
    expect(aviso).toHaveTextContent("Terreno medido indisponível agora. Mostrando o terreno antigo.");
    expect(aviso).toHaveAttribute("role", "status");
    expect(screen.getByTestId("legenda")).toHaveTextContent("Terreno primitivo");
    expect(screen.queryByTestId("aviso-superficie-nao-cobre")).toBeNull();
  });

  it("superfície que não cobre o intervalo: a legenda segue 'Terreno primitivo' e traz a nota curta", () => {
    montar({ intervalo: { superficieAviso: "nao_cobre" } });
    const legenda = screen.getByTestId("legenda");
    expect(within(legenda).getByTestId("aviso-superficie-nao-cobre")).toHaveTextContent("A superfície medida não cobre este intervalo.");
    expect(legenda).toHaveTextContent("Terreno primitivo");
    expect(screen.queryByTestId("aviso-superficie-indisponivel")).toBeNull();
  });

  it("sem aviso de superfície, nenhuma das duas notas aparece", () => {
    montar();
    expect(screen.queryByTestId("aviso-superficie-indisponivel")).toBeNull();
    expect(screen.queryByTestId("aviso-superficie-nao-cobre")).toBeNull();
  });

  it("com o terreno da superfície, os avisos da topografia antiga (recálculo e marcos no mesmo ponto) não aparecem; com o antigo, aparecem", () => {
    const FORA = [{ trecho: "999BBA0010", kmSnv: 10.4, kmMarcoUsado: 1.2, kmMarcoFora: 20.25, cotaFora: 150 }];
    const { unmount } = montar({ intervalo: { ...COM_SUPERFICIE, terrenoDesatualizados: 3, marcosFora: FORA } });
    expect(screen.queryByTestId("aviso-topografia-desatualizada")).toBeNull();
    expect(screen.queryByTestId("aviso-marcos-fora")).toBeNull();
    unmount();
    montar({ intervalo: { terrenoDesatualizados: 3, marcosFora: FORA } });
    expect(screen.getByTestId("aviso-topografia-desatualizada")).toBeInTheDocument();
    expect(screen.getByTestId("aviso-marcos-fora")).toBeInTheDocument();
  });
});
