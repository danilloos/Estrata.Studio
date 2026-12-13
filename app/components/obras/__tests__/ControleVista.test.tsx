import { describe, it, expect, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { ControleVista, type ControleVistaProps } from "../ControleVista";

function setup(p: Partial<ControleVistaProps> = {}) {
  const props: ControleVistaProps = {
    vista: "obras", onMudarVista: vi.fn(),
    contagem: { furos: 12, jazidas: 3, pedreiras: 2, usinas: 1 },
    camadasAtivas: ["furos", "jazidas", "pedreiras", "usinas"], onAlternarCamada: vi.fn(),
    estado: "pronto", onRecarregar: vi.fn(), ...p,
  };
  render(<ControleVista {...props} />);
  return props;
}

describe("ControleVista (T-212)", () => {
  it("D3: o contêiner ignora o ponteiro (não engole toque em furo debaixo); só o painel de camadas e o segmento o recebem", () => {
    setup({ vista: "materiais" });
    const raiz = screen.getByRole("radiogroup", { name: "Vista do mapa" }).parentElement!;
    expect(raiz.className).toContain("pointer-events-none");
    expect(screen.getByRole("radiogroup", { name: "Vista do mapa" }).className).toContain("pointer-events-auto");
    expect(screen.getByRole("group", { name: "Camadas de material" }).className).toContain("pointer-events-auto");
  });
  it("as duas vistas aparecem; escolher materiais chama onMudarVista", () => {
    const p = setup();
    fireEvent.click(screen.getAllByRole("radio", { name: /Investigação e materiais/ })[0]);
    expect(p.onMudarVista).toHaveBeenCalledWith("materiais");
    expect(screen.queryByRole("group", { name: "Camadas de material" })).not.toBeInTheDocument();
  });
  it("em materiais mostra as quatro camadas com contagem e aria-pressed", () => {
    const p = setup({ vista: "materiais", camadasAtivas: ["furos"] });
    const furos = screen.getByRole("button", { name: /Furos de sondagem.*12/ });
    expect(furos).toHaveAttribute("aria-pressed", "true");
    const usinas = screen.getByRole("button", { name: /Usinas de asfalto.*1/ });
    expect(usinas).toHaveAttribute("aria-pressed", "false");
    fireEvent.click(usinas);
    expect(p.onAlternarCamada).toHaveBeenCalledWith("usinas");
  });
  it("erro mostra alerta e tentar de novo", () => {
    const p = setup({ vista: "materiais", estado: "erro" });
    expect(screen.getByRole("alert")).toHaveTextContent("Não foi possível carregar os pontos.");
    fireEvent.click(screen.getByRole("button", { name: "Tentar novamente" }));
    expect(p.onRecarregar).toHaveBeenCalled();
  });
  it("carregando marca aria-busy", () => {
    setup({ vista: "materiais", estado: "carregando" });
    expect(screen.getByRole("group", { name: "Camadas de material" })).toHaveAttribute("aria-busy", "true");
    expect(screen.getByText("Carregando pontos…")).toBeInTheDocument();
  });
});
