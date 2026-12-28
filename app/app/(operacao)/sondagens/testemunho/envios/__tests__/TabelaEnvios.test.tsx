import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { TabelaEnvios } from "../TabelaEnvios";

const envio = (extra = {}) => ({
  id: "e1",
  codigo: "G-0001",
  dataEnvio: "2026-01-20",
  laboratorio: "Lab Um",
  transportadoPor: "João",
  testemunhos: 3,
  caixas: 2,
  cancelado: false,
  ...extra,
});

describe("TabelaEnvios", () => {
  it("mostra as contagens do envio despachado", () => {
    render(<TabelaEnvios envios={[envio()]} />);
    expect(screen.getAllByText("3").length).toBeGreaterThan(0);
  });

  it("envio cancelado não mostra zero: as peças saíram dele", () => {
    render(<TabelaEnvios envios={[envio({ cancelado: true, testemunhos: 0, caixas: 0 })]} />);
    expect(screen.queryByText("0")).toBeNull();
    expect(screen.getAllByText("Cancelado").length).toBeGreaterThan(0);
  });
});
