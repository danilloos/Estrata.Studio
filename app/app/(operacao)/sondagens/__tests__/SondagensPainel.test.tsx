import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import type { SondagemListRow } from "@/lib/sondagem/schema";
import { SondagensPainel } from "../SondagensPainel";

const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push, refresh: vi.fn() }) }));
// O mapa (WebGL) não roda no jsdom; aqui só interessa a seleção pela lista.
vi.mock("next/dynamic", () => ({
  default: () => (p: { destaqueId?: string | null }) => <div data-testid="mapa-stub" data-destaque={p.destaqueId ?? ""} />,
}));

const furo = (id: string, codigo: string, km: number | null): SondagemListRow => ({
  id, codigo, km, tipo: "spt", status: "rascunho", executora: "GEOBAHIA", data_fim: "2026-03-10",
  rodovia: "BR-116/BA", lado: null, prof_final_m: 12.45, cota_boca_m: null, cota_origem: null, origem_dado: "concessao",
  longitude: -41.5, latitude: -12.25,
});

const ROWS = [furo("a", "SP-01", 56.3), furo("b", "SP-02", 57), furo("c", "SP-03", null)];

beforeEach(() => push.mockReset());

describe("SondagensPainel", () => {
  it("perfil longitudinal só com 2 furos com km; link leva os ids", () => {
    render(<SondagensPainel sondagens={ROWS} pontos={[]} />);
    expect(screen.getByRole("button", { name: "Perfil longitudinal (0)" })).toBeDisabled();

    fireEvent.click(screen.getByLabelText("Selecionar SP-01 para o perfil longitudinal"));
    fireEvent.click(screen.getByLabelText("Selecionar SP-03 para o perfil longitudinal"));
    expect(screen.getByRole("button", { name: "Perfil longitudinal (1)" })).toBeDisabled();
    expect(screen.getByText(/1 selecionado fora da malha não entra no perfil/)).toBeInTheDocument();

    fireEvent.click(screen.getByLabelText("Selecionar SP-02 para o perfil longitudinal"));
    expect(screen.getByRole("link", { name: "Perfil longitudinal (2)" })).toHaveAttribute(
      "href",
      "/sondagens/perfil?ids=a,b"
    );
    // A caixa fica dentro da linha-botão: marcar não pode abrir o detalhe.
    expect(push).not.toHaveBeenCalled();
  });

  it("linha abre o detalhe; km em notação km+metros", () => {
    render(<SondagensPainel sondagens={ROWS} pontos={[]} />);
    expect(screen.getByText("BR-116/BA · 56+300")).toBeInTheDocument();
    expect(screen.getByText("BR-116/BA · fora da malha")).toBeInTheDocument();
    fireEvent.click(screen.getByText("SP-02"));
    expect(push).toHaveBeenCalledWith("/sondagens/b");
  });

  it("filtro novo poda a seleção aos furos visíveis; a contagem fora da malha só conta visíveis", () => {
    const { rerender } = render(<SondagensPainel sondagens={ROWS} pontos={[]} />);
    fireEvent.click(screen.getByLabelText("Selecionar SP-01 para o perfil longitudinal"));
    fireEvent.click(screen.getByLabelText("Selecionar SP-02 para o perfil longitudinal"));
    fireEvent.click(screen.getByLabelText("Selecionar SP-03 para o perfil longitudinal"));
    expect(screen.getByRole("link", { name: "Perfil longitudinal (2)" })).toBeInTheDocument();

    // Filtro aplicado: SP-02 e SP-03 saem do resultado.
    rerender(<SondagensPainel sondagens={[ROWS[0]]} pontos={[]} />);
    expect(screen.getByRole("button", { name: "Perfil longitudinal (1)" })).toBeDisabled();
    expect(screen.queryByText(/fora da malha não entra/)).toBeNull();

    // Voltando ao resultado completo, os furos podados não reaparecem marcados.
    rerender(<SondagensPainel sondagens={ROWS} pontos={[]} />);
    expect(screen.getByLabelText("Selecionar SP-02 para o perfil longitudinal")).not.toBeChecked();
    expect(screen.getByLabelText("Selecionar SP-01 para o perfil longitudinal")).toBeChecked();
  });

  it("foco numa linha da lista destaca o furo no mapa; sair limpa", () => {
    render(<SondagensPainel sondagens={ROWS} pontos={[]} />);
    const linha = screen.getByText("SP-02").closest("tr") as HTMLElement;
    fireEvent.focus(linha);
    expect(screen.getByTestId("mapa-stub")).toHaveAttribute("data-destaque", "b");
    fireEvent.blur(linha);
    expect(screen.getByTestId("mapa-stub")).toHaveAttribute("data-destaque", "");
  });
});
