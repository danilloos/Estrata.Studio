import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";

const h = vi.hoisted(() => ({ marcar: vi.fn() }));
vi.mock("@/lib/offline/db", () => ({ openOfflineStore: async () => ({}) }));
vi.mock("@/lib/offline/queue", () => ({ marcarEnvioMotorista: h.marcar }));

import { TicketOffline } from "../TicketOffline";
import type { SaidaCreatePayload } from "@/lib/offline/protocol";

const blob = new Blob([new Uint8Array([1])]);
const payload = (extra: Partial<SaidaCreatePayload> = {}): SaidaCreatePayload => ({
  usinaId: "u", motoristaWhatsapp: "5571999998888", fotos: { termometro: blob, caminhao: blob, caminhaoOriginal: blob },
  dados: {} as SaidaCreatePayload["dados"],
  ticket: {
    codigo: "FFNA-AA2C", status: "emitida", dataHora: "2026-12-01T18:24:00.000Z", placa: "ABC1D23", pesoT: 18, temperaturaC: 160,
    ticketBalanca: "TK", lote: "L", usina: "U", traco: "D", cliente: "", obra: "Obra", rodovia: "BR-116", km: 412.3,
    sentido: "norte", faixa: "faixa_a", retencaoDestino: null, retencaoEncerrada: false, localizacao: null,
    localizacaoImprecisa: false, fotosPendentes: true,
  },
  ...extra,
});

function setOnline(v: boolean) {
  Object.defineProperty(navigator, "onLine", { configurable: true, get: () => v });
}

beforeEach(() => vi.clearAllMocks());
afterEach(() => setOnline(true));

describe("TicketOffline (fatia 5, DECISÃO-83)", () => {
  it("sem sinal: mostra código, placa, QR e 'foto pendente'; 'Enviar ao motorista' vai para a fila", async () => {
    setOnline(false);
    render(<TicketOffline opId="op-1" payload={payload()} url="https://x/c/FFNA-AA2C?destino=BR-116-km-412.300" onFechar={() => {}} />);
    expect(screen.getByTestId("ticket-codigo")).toHaveTextContent("FFNA-AA2C");
    expect(screen.getByText(/foto pendente de envio/i)).toBeInTheDocument();
    expect(screen.getByRole("img", { name: /QR/i })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /enviar ao motorista/i }));
    await waitFor(() => expect(h.marcar).toHaveBeenCalledWith({}, "op-1", true));
    expect(screen.getByRole("button", { name: /na fila/i })).toBeDisabled();
  });

  it("com sinal e envio pendente: 'Enviar agora ao motorista' abre o wa.me", () => {
    setOnline(true);
    render(<TicketOffline opId="op-1" payload={payload({ envioMotoristaPendente: true })} url="https://x/c/FFNA-AA2C" onFechar={() => {}} />);
    const link = screen.getByRole("link", { name: /enviar agora ao motorista/i });
    expect(link.getAttribute("href")).toMatch(/^https:\/\/wa\.me\/5571999998888\?text=/);
  });

  it("carga retida (temperatura fora na cópia local): sem envio ao motorista", () => {
    setOnline(true);
    const p = payload();
    render(<TicketOffline opId="op-1" payload={{ ...p, ticket: { ...p.ticket, status: "retida" } }} url="u" onFechar={() => {}} />);
    expect(screen.queryByRole("link", { name: /motorista/i })).toBeNull();
  });
});
