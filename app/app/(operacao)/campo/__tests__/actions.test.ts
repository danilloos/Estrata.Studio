import { describe, it, expect, vi, beforeEach } from "vitest";

// T-224 F4 (item 14): Server Action recebe qualquer forma do cliente.
const getLoteByTicketMock = vi.fn();
vi.mock("@/lib/auth", () => ({
  requireUser: vi.fn().mockResolvedValue({ id: "u1" }),
  requireActiveObra: vi.fn().mockResolvedValue("o1"),
}));
vi.mock("@/lib/lote/qr/queries", () => ({
  getLoteByTicket: (...a: unknown[]) => getLoteByTicketMock(...a),
}));

import { consultarTicketAction } from "../actions";

describe("T-224 F4 consultarTicketAction — entrada", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getLoteByTicketMock.mockResolvedValue(null);
  });

  it.each([[{ $ne: "" }], [null], [123], ["   "], ["x".repeat(51)]])("recusa %j sem consultar", async (ticket) => {
    const r = await consultarTicketAction(ticket as unknown as string);
    expect(r.ok).toBe(false);
    expect(getLoteByTicketMock).not.toHaveBeenCalled();
  });

  it("consulta com o ticket aparado", async () => {
    const r = await consultarTicketAction("  TK-001 ");
    expect(r).toEqual({ ok: true, lote: null });
    expect(getLoteByTicketMock).toHaveBeenCalledWith("o1", "TK-001");
  });
});
