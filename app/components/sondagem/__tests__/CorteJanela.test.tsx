import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { CorteJanela, type CamadaCorte } from "../CorteJanela";

const c = (funcao: string | null, materialCod: string | null, de: number, ate: number, extra: Partial<CamadaCorte> = {}): CamadaCorte => ({ funcao, materialCod, materialTexto: null, de, ate, ...extra });
const desenhar = (camadas: CamadaCorte[]) => render(<CorteJanela codigo="PP-01" camadas={camadas} />);

describe("CorteJanela", () => {
  it("uma caixa por camada na escala, espessura em cm e total sem o subleito", () => {
    const { container } = desenhar([
      c("revestimento", "concreto_asfaltico", 0, 0.05),
      c("base", "brita_graduada", 0.05, 0.2),
      c("subleito", "solo_estabilizado", 0.2, 0.6),
    ]);
    expect(screen.getByRole("img", { name: "Corte em caixa de PP-01. Espessura total: 20 cm." })).toBeInTheDocument();
    const alturas = [...container.querySelectorAll("rect[data-camada]")].map((r) => Number(r.getAttribute("height")));
    expect(alturas).toHaveLength(2);
    expect(alturas[1] / alturas[0]).toBeCloseTo(3, 5);
    expect(container.querySelectorAll("path[data-subleito]")).toHaveLength(1);
    expect(screen.getByText("5 cm")).toBeInTheDocument();
    expect(screen.getByText("15 cm")).toBeInTheDocument();
    expect(screen.getByText("Espessura total: 20 cm")).toBeInTheDocument();
  });

  it("rótulos de camadas finas não se sobrepõem", () => {
    const { container } = desenhar([0, 1, 2, 3].map((i) => c("revestimento", "concreto_asfaltico", i / 100, (i + 1) / 100)));
    const blocos = [...container.querySelectorAll("g[data-rotulo]")].map((g) => {
      const y = [...g.querySelectorAll("text")].map((t) => Number(t.getAttribute("y")));
      return [Math.min(...y), Math.max(...y)];
    });
    expect(blocos).toHaveLength(4);
    for (let i = 1; i < blocos.length; i++) expect(blocos[i][0] - blocos[i - 1][1]).toBeGreaterThanOrEqual(15);
  });

  it("quem usa leitor de tela recebe as camadas em texto", () => {
    desenhar([c("revestimento", "concreto_asfaltico", 0, 0.05, { estados: ["Deformada"] }), c("subleito", null, 0.05, 0.5)]);
    expect(screen.getByRole("img")).toHaveAccessibleDescription("Revestimento, Concreto asfáltico, 5 cm, Deformada; Subleito, Não informado");
  });

  it("primeira camada fina não encosta no texto da superfície", () => {
    const { container } = desenhar([c("revestimento", "concreto_asfaltico", 0, 0.03, { estados: ["Deformada", "Desagregada"] })]);
    const superficie = Number(screen.getByText(/Superfície do pavimento/).getAttribute("y"));
    expect(Number(container.querySelector("g[data-rotulo] text")!.getAttribute("y")) - superficie).toBeGreaterThanOrEqual(15);
  });

  it("camada incompleta continua no desenho e diz o que falta", () => {
    desenhar([c(null, null, 0, 0.1), c("base", "outro", 0.1, 0.2, { materialTexto: "Escória", estados: ["Mal compactada (visual, a confirmar)"] })]);
    expect(screen.getByText("Função não informada")).toBeInTheDocument();
    expect(screen.getByText("Escória")).toBeInTheDocument();
    expect(screen.getByRole("img").textContent).toContain("Mal compactada");
    expect(screen.getByText("Há camada sem função: ela não entra na espessura total.")).toBeInTheDocument();
  });

  it("intervalo sem camada fica vazio e a escala segue a profundidade real", () => {
    const { container } = desenhar([c("revestimento", "concreto_asfaltico", 0, 0.05), c("base", "brita_graduada", 0.1, 0.2)]);
    const [a, b] = [...container.querySelectorAll("rect[data-camada]")];
    expect(Number(b.getAttribute("y")) - Number(a.getAttribute("y"))).toBeCloseTo(2 * Number(a.getAttribute("height")), 5);
  });

  it("sem camada desenhável, diz o que fazer", () => {
    desenhar([c("base", null, 0.2, 0.2)]);
    expect(screen.queryByRole("img")).toBeNull();
    expect(screen.getByText("Sem camada com profundidade. Preencha a aba Camadas para ver o corte.")).toBeInTheDocument();
  });
});
