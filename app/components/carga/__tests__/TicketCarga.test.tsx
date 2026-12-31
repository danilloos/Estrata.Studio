import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { TicketCarga } from "../TicketCarga";
import type { TicketCargaDados } from "@/lib/carga/schema";

const T: TicketCargaDados = {
  codigo: "K7M2-Q9T6", status: "emitida", dataHora: "2026-12-01T13:05:00Z", placa: "ABC1234", pesoT: 18.5,
  temperaturaC: 160, ticketBalanca: "TK-1", lote: "SAI01-20261201-001", usina: "Usina 1", traco: "DOS-1",
  cliente: "Cliente X", obra: "Obra A", rodovia: "BR-116", km: 412.3, sentido: "norte", faixa: "faixa_a",
  retencaoDestino: null, retencaoEncerrada: false, localizacao: "conforme", localizacaoImprecisa: false,
};

describe("TicketCarga", () => {
  it("código grande, placa ACIMA do QR e km de destino abaixo (L5)", () => {
    render(<TicketCarga ticket={T} url="https://x/c/K7M2-Q9T6?destino=BR-116-km-412.300" />);
    expect(screen.getByTestId("ticket-codigo")).toHaveTextContent("K7M2-Q9T6");
    const placa = screen.getByTestId("ticket-placa");
    const qr = screen.getByLabelText(/QR Code da carga/);
    const destino = screen.getByTestId("ticket-destino");
    expect(placa).toHaveTextContent("ABC-1234");
    expect(destino).toHaveTextContent("BR-116 km 412+300");
    expect(placa.compareDocumentPosition(qr) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(qr.compareDocumentPosition(destino) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    const concessionaria = screen.getByTestId("ticket-concessionaria");
    expect(concessionaria).toHaveTextContent("Cliente X");
    expect(concessionaria.compareDocumentPosition(screen.getByTestId("ticket-codigo")) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getByText("01/12/2026, 10:05")).toBeInTheDocument();
  });

  it("faixa: rótulo novo, também para o código antigo guardado no ticket da fila", () => {
    const { rerender } = render(<TicketCarga ticket={T} url="u" />);
    expect(screen.getByText(/· Faixa 1$/)).toBeInTheDocument();
    rerender(<TicketCarga ticket={{ ...T, faixa: "faixa_3" }} url="u" />);
    expect(screen.getByText(/· Faixa 3$/)).toBeInTheDocument();
  });

  it("carga retida mostra o aviso e o destino", () => {
    render(<TicketCarga ticket={{ ...T, status: "retida", retencaoDestino: "retorno_usina", retencaoEncerrada: true }} url="u" />);
    expect(screen.getByRole("alert")).toHaveTextContent(/não liberada para transporte nem descarga/);
    expect(screen.getByRole("alert")).toHaveTextContent(/Retorno à usina · retenção encerrada/);
  });

  it("4b: localização conforme não mostra selo", () => {
    render(<TicketCarga ticket={T} url="u" />);
    expect(screen.queryByTestId("selos-localizacao")).toBeNull();
  });

  it("4b: selos de inconformidade, sem localização e imprecisa (sem coordenada)", () => {
    const { rerender } = render(<TicketCarga ticket={{ ...T, localizacao: "fora", localizacaoImprecisa: true }} url="u" />);
    const selos = screen.getByTestId("selos-localizacao");
    expect(selos).toHaveTextContent("Inconformidade de localização");
    expect(selos).toHaveTextContent("Localização imprecisa");
    rerender(<TicketCarga ticket={{ ...T, localizacao: "sem_gps" }} url="u" />);
    expect(screen.getByTestId("selos-localizacao")).toHaveTextContent("Sem localização");
  });

  it("carga cancelada avisa que o código não vale", () => {
    render(<TicketCarga ticket={{ ...T, status: "cancelada" }} url="u" />);
    expect(screen.getByRole("alert")).toHaveTextContent(/cancelada/i);
  });

  it("T-250 6: descarregada (com a hora) ou recusada na pista; sem descarga não mostra nada", () => {
    const { rerender } = render(<TicketCarga ticket={{ ...T, descarga: { status: "registrada", dataHora: "2026-12-01T15:30:00Z" } }} url="u" />);
    expect(screen.getByTestId("ticket-descarga")).toHaveTextContent("Descarregada em 01/12/2026, 12:30");
    rerender(<TicketCarga ticket={{ ...T, descarga: { status: "recusada_pista", dataHora: "2026-12-01T15:30:00Z" } }} url="u" />);
    expect(screen.getByTestId("ticket-descarga")).toHaveTextContent(/Recusada na pista/);
    rerender(<TicketCarga ticket={{ ...T, descarga: null }} url="u" />);
    expect(screen.queryByTestId("ticket-descarga")).toBeNull();
  });
});
