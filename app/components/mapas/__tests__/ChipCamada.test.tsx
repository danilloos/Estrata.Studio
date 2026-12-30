import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { ChipCamada } from "../ChipCamada";

describe("ChipCamada (T-266)", () => {
  it("mostra o rótulo e anuncia o estado ligado/desligado", () => {
    const { rerender } = render(
      <ChipCamada cor="#B3352E" ativo testId="chip-nc" onClick={() => {}}>
        Não conformidade (3)
      </ChipCamada>
    );
    const chip = screen.getByRole("button", { name: /não conformidade \(3\)/i });
    expect(chip).toHaveAttribute("aria-pressed", "true");
    expect(chip).toHaveAttribute("data-testid", "chip-nc");
    expect(chip).toHaveAttribute("data-ativo", "true");

    rerender(
      <ChipCamada cor="#B3352E" ativo={false} testId="chip-nc" onClick={() => {}}>
        Não conformidade (3)
      </ChipCamada>
    );
    expect(chip).toHaveAttribute("aria-pressed", "false");
    expect(chip).toHaveAttribute("data-ativo", "false");
  });

  it("chama onClick ao tocar", () => {
    const onClick = vi.fn();
    render(
      <ChipCamada cor="#003d3d" ativo onClick={onClick}>
        Trechos (1)
      </ChipCamada>
    );
    fireEvent.click(screen.getByRole("button", { name: /trechos/i }));
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it("no painel tem altura de toque de 44 px no celular; sobre o mapa estende a área sem crescer", () => {
    render(
      <>
        <ChipCamada cor="#003d3d" ativo onClick={() => {}} testId="painel">Painel</ChipCamada>
        <ChipCamada cor="#003d3d" ativo onClick={() => {}} testId="mapa" sobreMapa>Mapa</ChipCamada>
      </>
    );
    expect(screen.getByTestId("painel").className).toContain("min-h-11");
    const sobre = screen.getByTestId("mapa").className;
    expect(sobre).not.toContain("min-h-11");
    expect(sobre).toContain("before:inset-y-[-7px]");
  });
});
