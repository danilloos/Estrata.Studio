import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";

const h = vi.hoisted(() => ({ redirect: vi.fn(), getTicketPublico: vi.fn() }));
vi.mock("next/navigation", () => ({
  redirect: (u: string) => {
    h.redirect(u);
    throw new Error("NEXT_REDIRECT");
  },
}));
vi.mock("@/lib/carga/queries", () => ({ getTicketPublico: h.getTicketPublico }));

import BuscaCargaPage from "../page";
import TicketPublicoPage from "../[codigo]/page";

beforeEach(() => vi.clearAllMocks());

describe("/c — busca do ticket (sem login)", () => {
  it("código com erro de conferência: mensagem antes de consultar", async () => {
    render(await BuscaCargaPage({ searchParams: Promise.resolve({ codigo: "2345-678Y" }) }));
    expect(screen.getByRole("alert")).toHaveTextContent(/erro de digitação/i);
    expect(h.redirect).not.toHaveBeenCalled();
  });

  it("código válido (minúsculo, sem hífen) vai para /c/<código formatado>", async () => {
    await expect(BuscaCargaPage({ searchParams: Promise.resolve({ codigo: "2345678x" }) })).rejects.toThrow("NEXT_REDIRECT");
    expect(h.redirect).toHaveBeenCalledWith("/c/2345-678X");
  });
});

describe("/c/<código>", () => {
  it("/c/%25 (o Next entrega '%') não quebra: vai como veio para a conferência", async () => {
    h.getTicketPublico.mockResolvedValue({ ok: false, motivo: "conferencia" });
    render(await TicketPublicoPage({ params: Promise.resolve({ codigo: "%" }) }));
    expect(h.getTicketPublico).toHaveBeenCalledWith("%");
    expect(screen.getByRole("alert")).toHaveTextContent(/erro de digitação/i);
  });

  it("limite de tentativas mostra a frase sem dados", async () => {
    h.getTicketPublico.mockResolvedValue({ ok: false, motivo: "limite" });
    render(await TicketPublicoPage({ params: Promise.resolve({ codigo: "2345-678X" }) }));
    expect(screen.getByRole("alert")).toHaveTextContent(/muitas consultas/i);
  });

  it("fatia 5 (DECISÃO-83): código válido sem registro = 'carga ainda não sincronizada' (sem nenhum outro dado)", async () => {
    h.getTicketPublico.mockResolvedValue({ ok: false, motivo: "nao_encontrado" });
    render(await TicketPublicoPage({ params: Promise.resolve({ codigo: "2345-678X" }) }));
    expect(screen.getByRole("alert")).toHaveTextContent(/carga ainda não sincronizada/i);
  });

  it("fatia 5 (L27): ticket com fotos ainda no celular mostra 'foto pendente de envio'", async () => {
    h.getTicketPublico.mockResolvedValue({
      ok: true,
      ticket: {
        codigo: "2345-678X", status: "emitida", dataHora: "2026-12-01T13:00:00Z", placa: "ABC1D23", pesoT: 18, temperaturaC: 160,
        ticketBalanca: "TK", lote: "L", usina: "U", traco: "D", cliente: "Cliente", obra: "Obra", rodovia: "BR-116", km: 412.3,
        sentido: "norte", faixa: "faixa_a", retencaoDestino: null, retencaoEncerrada: false,
        localizacao: "conforme", localizacaoImprecisa: false, fotosPendentes: true,
      },
    });
    render(await TicketPublicoPage({ params: Promise.resolve({ codigo: "2345-678X" }) }));
    expect(screen.getByText(/foto pendente de envio/i)).toBeInTheDocument();
  });

  it("ticket encontrado: mostra o ticket com o QR de destino", async () => {
    h.getTicketPublico.mockResolvedValue({
      ok: true,
      ticket: {
        codigo: "2345-678X", status: "emitida", dataHora: "2026-12-01T13:00:00Z", placa: "ABC1D23", pesoT: 18, temperaturaC: 160,
        ticketBalanca: "TK", lote: "L", usina: "U", traco: "D", cliente: "Cliente", obra: "Obra", rodovia: "BR-116", km: 412.3,
        sentido: "norte", faixa: "faixa_a", retencaoDestino: null, retencaoEncerrada: false,
        localizacao: "fora", localizacaoImprecisa: true,
      },
    });
    render(await TicketPublicoPage({ params: Promise.resolve({ codigo: "2345-678X" }) }));
    expect(screen.getByTestId("ticket-codigo")).toHaveTextContent("2345-678X");
    expect(screen.queryByText(/motorista/i)).toBeNull();
    // 4b: o público vê o selo, nunca a coordenada nem a foto.
    expect(screen.getByTestId("selos-localizacao")).toHaveTextContent("Inconformidade de localização");
    expect(screen.getByTestId("selos-localizacao")).toHaveTextContent("Localização imprecisa");
    expect(screen.queryByTestId("saida-localizacao")).toBeNull();
    expect(screen.queryByRole("img", { name: /caminhão/i })).toBeNull();
  });
});
