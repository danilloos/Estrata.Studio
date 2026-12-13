import { describe, it, expect, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { LegendaMapa, type LegendaMapaProps } from "../LegendaMapa";
import { estilosPresentes, ROTULO_TRACO } from "../legenda_traco";
import { obraN } from "./_fixtura_niveis";

const TIPOS = [
  { token: "duplicacao", rotulo: "Duplicação", n: 3, icone: "duplicacao" },
  { token: "sem_tipo", rotulo: "Sem tipo", n: 1, icone: "obra" },
];
function setup(p: Partial<LegendaMapaProps> = {}) {
  const props: LegendaMapaProps = {
    contagem: { ativo: 3, pausado: 1, encerrado: 0 }, situacoesAtivas: ["ativo"], onAlternarSituacao: vi.fn(),
    tipos: TIPOS, tiposAtivos: [], onAlternarTipo: vi.fn(), ...p,
  };
  render(<LegendaMapa {...props} />);
  return props;
}

describe("LegendaMapa (T-212)", () => {
  it("situação alterna", () => {
    const p = setup();
    fireEvent.click(screen.getByRole("button", { name: /Pausada \(1\)/ }));
    expect(p.onAlternarSituacao).toHaveBeenCalledWith("pausado");
  });
  it("tipo alterna; sem filtro todos ficam pressionados", () => {
    const p = setup();
    const dup = screen.getByRole("button", { name: /Duplicação \(3\)/ });
    expect(dup).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: /Sem tipo \(1\)/ })).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(dup);
    expect(p.onAlternarTipo).toHaveBeenCalledWith("duplicacao");
  });
  it("com filtro, só os listados ficam pressionados", () => {
    setup({ tiposAtivos: ["sem_tipo"] });
    expect(screen.getByRole("button", { name: /Duplicação/ })).toHaveAttribute("aria-pressed", "false");
    expect(screen.getByRole("button", { name: /Sem tipo/ })).toHaveAttribute("aria-pressed", "true");
  });
  it("sem tipos não há linha de tipos; sem callback os tipos não são botões", () => {
    setup({ tipos: [] });
    expect(screen.queryByRole("group", { name: /tipo de obra/ })).not.toBeInTheDocument();
  });
  it("sem onAlternarTipo os tipos viram texto", () => {
    setup({ onAlternarTipo: undefined });
    expect(screen.queryByRole("button", { name: /Duplicação/ })).not.toBeInTheDocument();
    expect(screen.getByText(/Duplicação/)).toBeInTheDocument();
  });

  describe("modo recolhido (T-282, defeito do celular)", () => {
    it("situação fica à mostra; tipos e traçado vão num <details> fechado de 44 px", () => {
      setup({ recolhida: true, traco: ["demais"] });
      expect(screen.getByRole("group", { name: "Legenda: situação da obra" })).toBeInTheDocument();
      const resumo = screen.getByText("Tipos e traçado");
      expect(resumo.tagName).toBe("SUMMARY");
      expect(resumo.className).toContain("min-h-[44px]");
      const detalhes = resumo.closest("details") as HTMLDetailsElement;
      expect(detalhes.open).toBe(false);
      expect(detalhes).toContainElement(screen.getByRole("group", { name: "Legenda: tipo de obra", hidden: true }));
      expect(detalhes).toContainElement(screen.getByRole("group", { name: "Legenda: traçado", hidden: true }));
      expect(screen.getByRole("group", { name: "Legenda: situação da obra" }).closest("details")).toBeNull();
    });
    it("sem tipos nem traçado não há <details>; sem a prop a legenda é a de sempre", () => {
      setup({ recolhida: true, tipos: [], traco: [] });
      expect(screen.queryByText("Tipos e traçado")).not.toBeInTheDocument();
    });
    it("sem 'recolhida' não há <details>", () => {
      setup({ traco: ["demais"] });
      expect(screen.queryByText("Tipos e traçado")).not.toBeInTheDocument();
    });
  });

  describe("grupo Traçado (T-281, desenho §5.6d)", () => {
    const faixa = (sentido: string | null = null) => [{
      id: "f", rodovia: "BR-116", km_inicial: 1, km_final: 2, sentido, linha: [[-40, -12], [-40, -11]] as [number, number][],
    }];
    it("estilosPresentes lista só o que está na tela, com lado informado ou não", () => {
      expect(estilosPresentes([])).toEqual([]);
      const dupSem = obraN({ id: "a", tipo_chave: "duplicacao", faixas: faixa() });
      // T-281 Z2: duplicação sem lado tem linha própria na legenda (descreve as duas pistas centradas).
      expect(estilosPresentes([dupSem])).toEqual(["duplicacao_sem_lado"]);
      expect(estilosPresentes([obraN({ id: "m", tipo_chave: "vias_marginais", faixas: faixa() })])).toEqual(["sem_lado"]);
      const dupCom = obraN({ id: "b", tipo_chave: "duplicacao", lado_pista_nova: "direito", faixas: faixa() });
      const marg = obraN({ id: "c", tipo_chave: "vias_marginais", faixas: faixa("crescente") });
      const faixaAd = obraN({ id: "d", tipo_chave: "faixa_adicional", faixas: faixa("Norte") });
      const outra = obraN({ id: "e", tipo_chave: "oae", faixas: faixa() });
      expect(estilosPresentes([dupCom, marg, faixaAd, outra, dupSem])).toEqual([
        "duplicacao", "duplicacao_sem_lado", "faixa_adicional", "vias_marginais", "demais",
      ]);
      expect(estilosPresentes([obraN({ id: "x", tipo_chave: "duplicacao", faixas: [] })])).toEqual([]);
    });
    it("legenda mostra o grupo com os textos do desenho e amostra em SVG", () => {
      setup({ traco: ["duplicacao", "duplicacao_sem_lado", "sem_lado"] });
      const grupo = screen.getByRole("group", { name: "Legenda: traçado" });
      expect(grupo).toHaveTextContent("Duplicação: pista existente (contínua) e pista nova (tracejada)");
      expect(grupo).toHaveTextContent("Duplicação sem lado informado: pistas centradas no eixo");
      expect(grupo).toHaveTextContent("Lado não informado: linha no eixo");
      expect(grupo.querySelectorAll("svg")).toHaveLength(3);
      expect(ROTULO_TRACO.demais).toBe("Demais obras: linha no eixo da rodovia");
      expect(ROTULO_TRACO.faixa_adicional).toBe("Faixa adicional: linha média, do lado da faixa");
      expect(ROTULO_TRACO.vias_marginais).toBe("Vias marginais: linha fina, do lado da marginal");
    });
    it("T-282: 'provisoria' só entra quando há acesso provisório desenhado; vai por último", () => {
      const prov = obraN({ id: "p", tipo_chave: "acessos", localizacao: "provisoria", faixas: faixa() });
      const conf = obraN({ id: "c", tipo_chave: "acessos", localizacao: "confirmada", faixas: faixa() });
      const semGeo = obraN({ id: "s", tipo_chave: "acessos", localizacao: "provisoria", faixas: [], ponto: null });
      expect(estilosPresentes([conf])).toEqual(["demais"]);
      expect(estilosPresentes([semGeo])).toEqual([]);
      expect(estilosPresentes([prov, conf])).toEqual(["demais", "provisoria"]);
      const dup = obraN({ id: "d", tipo_chave: "duplicacao", lado_pista_nova: "direito", faixas: faixa() });
      expect(estilosPresentes([prov, dup])).toEqual(["duplicacao", "demais", "provisoria"]);
    });
    it("T-282: legenda mostra 'Acesso com localização provisória: linha mais clara' com amostra a 45 %", () => {
      setup({ traco: ["demais", "provisoria"] });
      const grupo = screen.getByRole("group", { name: "Legenda: traçado" });
      expect(grupo).toHaveTextContent("Acesso com localização provisória: linha mais clara");
      expect(ROTULO_TRACO.provisoria).toBe("Acesso com localização provisória: linha mais clara");
      const svgs = grupo.querySelectorAll("svg");
      expect(svgs).toHaveLength(2);
      expect(svgs[1].getAttribute("opacity")).toBe("0.45");
      expect(svgs[0].getAttribute("opacity")).toBeNull();
    });
    it("sem estilos, o grupo não aparece", () => {
      setup({ traco: [] });
      expect(screen.queryByRole("group", { name: "Legenda: traçado" })).not.toBeInTheDocument();
      setup();
      expect(screen.queryByRole("group", { name: "Legenda: traçado" })).not.toBeInTheDocument();
    });
  });
});
