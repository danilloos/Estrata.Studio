/**
 * Chips de Cpk da seção CEP: Cpk ausente (sem limites de especificação, ex.: teor de betume sem teor alvo)
 * aparece como "sem cálculo", neutro, e nunca como "incapaz" (vermelho).
 */
import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";

vi.mock("@/lib/cep/series", () => ({
  getCepSeries: async () => null,
  parametrosCepAtivos: () => [{ chave: "teor_betume", label: "Teor de betume" }],
}));
vi.mock("../CepSectionClient", () => ({ CepSectionClient: () => null }));

import { CepSection } from "../CepSection";

const kpi = (cpk: number | null) => ({
  parametro: "teor_betume" as const,
  label: "Teor de betume",
  media: 5.1,
  desvio: 0.1,
  cpk,
  n: 4,
});

describe("CepSection — chip de Cpk", () => {
  it("Cpk ausente: palavra 'sem cálculo', status neutro, nunca 'incapaz'", async () => {
    render(await CepSection({ kpis: [kpi(null)], obraId: "o1" }));
    const chip = screen.getByTestId("cep-chip-teor_betume");
    expect(chip.textContent).toContain("Cpk sem cálculo");
    expect(chip.textContent).not.toContain("—");
    expect(chip.getAttribute("data-cpk-status")).toBe("sem_calculo");
    expect(chip.className).not.toContain("danger");
  });

  it("Cpk com número continua classificado (1,50 = capaz)", async () => {
    render(await CepSection({ kpis: [kpi(1.5)], obraId: "o1" }));
    const chip = screen.getByTestId("cep-chip-teor_betume");
    expect(chip.textContent).toContain("Cpk 1,50");
    expect(chip.getAttribute("data-cpk-status")).toBe("capaz");
  });
});
