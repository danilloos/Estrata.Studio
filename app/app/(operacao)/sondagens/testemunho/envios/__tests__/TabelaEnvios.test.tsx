import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import type { EnvioLinha } from "@/lib/testemunho/envio";
import { TabelaEnvios } from "../TabelaEnvios";

const envio = (extra: Partial<EnvioLinha> = {}): EnvioLinha => ({
  id: "e1",
  codigo: "G-0001",
  dataEnvio: "2026-01-20",
  laboratorio: "Lab Um",
  transportadoPor: "João",
  testemunhos: 3,
  caixas: 2,
  cancelado: false,
  situacao: "despachado",
  conferidos: 0,
  avisos: 0,
  ...extra,
});

describe("TabelaEnvios", () => {
  it("mostra as contagens do envio despachado", () => {
    render(<TabelaEnvios envios={[envio()]} />);
    expect(screen.getAllByText("3").length).toBeGreaterThan(0);
  });

  it("envio cancelado não mostra zero: as peças saíram dele", () => {
    render(<TabelaEnvios envios={[envio({ cancelado: true, situacao: "cancelado", testemunhos: 0, caixas: 0 })]} />);
    expect(screen.queryByText("0")).toBeNull();
    expect(screen.getAllByText("Cancelado").length).toBeGreaterThan(0);
  });

  it("mostra a situação do recebimento e quantos avisos esperam o gestor", () => {
    render(<TabelaEnvios envios={[envio({ situacao: "recebido_com_falta", conferidos: 2, avisos: 1 })]} />);
    expect(screen.getAllByText("Recebido com falta").length).toBeGreaterThan(0);
    expect(screen.getAllByText("1 aviso").length).toBeGreaterThan(0);
  });
});
