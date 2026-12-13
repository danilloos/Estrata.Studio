import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import type { OfflineOp, SaidaCreatePayload } from "@/lib/offline/protocol";

const h = vi.hoisted(() => ({ ops: [] as OfflineOp[] }));
vi.mock("@/lib/offline/db", () => ({ openOfflineStore: async () => ({}) }));
vi.mock("@/lib/offline/queue", () => ({ listOps: async () => h.ops, onQueueChanged: () => () => undefined }));
vi.mock("@/components/carga/TicketOffline", () => ({
  TicketOffline: (p: { payload: SaidaCreatePayload }) => <div data-testid="ticket-offline">{p.payload.ticket.codigo}</div>,
}));

import { SaidasNoAparelho } from "../SaidasNoAparelho";

const blob = new Blob([new Uint8Array([1])]);
function op(id: string, lote: string, extra: Partial<SaidaCreatePayload> = {}, opExtra: Partial<OfflineOp> = {}): OfflineOp {
  return {
    id, kind: "saida_create", createdAt: "2026-12-01T12:00:00.000Z", status: "pending", attempts: 0, summary: "",
    payload: {
      usinaId: "u", motoristaWhatsapp: null, fotos: { termometro: blob, caminhao: blob, caminhaoOriginal: blob },
      dados: { lote_id: lote } as SaidaCreatePayload["dados"],
      ticket: { codigo: `COD-${id}`, placa: "ABC1D23", rodovia: "BR-116", km: 410 } as SaidaCreatePayload["ticket"],
      ...extra,
    },
    ...opExtra,
  };
}

beforeEach(() => {
  h.ops = [];
});

describe("SaidasNoAparelho (fatia 5)", () => {
  it("lista só as saídas do lote que estão no celular, com a situação de cada uma; toque abre o ticket", async () => {
    h.ops = [
      op("1", "lote-a"),
      op("2", "lote-a", { sincronizada: true, envioMotoristaPendente: true }),
      op("3", "lote-a", {}, { status: "error", lastError: "Sem permissão" }),
      op("4", "lote-b"),
    ];
    render(<SaidasNoAparelho loteId="lote-a" />);
    expect(await screen.findByText(/não sincronizadas \(3\)/i)).toBeInTheDocument();
    expect(screen.getByText(/aguardando sinal/i)).toBeInTheDocument();
    expect(screen.getByText(/foto pendente de envio · envio ao motorista pendente/i)).toBeInTheDocument();
    expect(screen.getByText(/recusada: sem permissão/i)).toBeInTheDocument();
    expect(screen.queryByText("COD-4")).toBeNull();
    fireEvent.click(screen.getByText("COD-1"));
    expect(screen.getByTestId("ticket-offline")).toHaveTextContent("COD-1");
  });

  it("5b: dados no servidor com erro nas fotos aparece como 'no servidor · foto pendente', não como recusada", async () => {
    h.ops = [op("5", "lote-a", { sincronizada: true }, { status: "error", lastError: "foto" })];
    render(<SaidasNoAparelho loteId="lote-a" />);
    expect(await screen.findByText(/no servidor · foto pendente de envio/i)).toBeInTheDocument();
    expect(screen.queryByText(/recusada/i)).toBeNull();
  });

  it("fila vazia: não mostra nada", async () => {
    const { container } = render(<SaidasNoAparelho loteId="lote-a" />);
    await new Promise((r) => setTimeout(r, 10));
    expect(container).toBeEmptyDOMElement();
  });
});
