import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { EtiquetaAmostra } from "../EtiquetaAmostra";

const AMOSTRA = { codigo: "AM-000001", material: "mistura", origem: "pista", local: "Km 12+300, faixa 1", massaKg: 12.5, colhidaEm: "2026-12-30T14:05:00Z" } as const;

describe("EtiquetaAmostra", () => {
  it("traz a concessionária, o material, a origem e a quantidade; o QR leva só o código", () => {
    render(<EtiquetaAmostra amostra={AMOSTRA} concessionaria="Concessionária Exemplo" />);
    expect(screen.getByTestId("etiqueta-concessionaria")).toHaveTextContent("Concessionária Exemplo");
    expect(screen.getByTestId("etiqueta-tipo")).toHaveTextContent("Amostra");
    expect(screen.getByTestId("etiqueta-origem")).toHaveTextContent("Pista, atrás da vibroacabadora");
    expect(screen.getByTestId("etiqueta-quantidade")).toHaveTextContent("12,5 kg");
    expect(screen.getByTestId("qr-code")).toHaveAttribute("data-qr-value", "AM-000001");
  });
});
