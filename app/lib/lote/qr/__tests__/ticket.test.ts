import { describe, it, expect, vi, beforeEach } from "vitest";

// T-224 F4 (B-15): o ticket lido do QR vai para um ILIKE. `%` e `_` são
// curingas — "%" casaria o primeiro lote da obra. Escapados, viram literal.
const ilikeMock = vi.fn();

vi.mock("@/lib/supabase-server", () => ({
  createServerClient: async () => ({
    from: () => {
      const q = {
        select: () => q,
        eq: () => q,
        or: () => q,
        ilike: (col: string, v: string) => {
          ilikeMock(col, v);
          return q;
        },
        maybeSingle: async () => ({ data: null, error: null }),
      };
      return q;
    },
  }),
}));
vi.mock("@/lib/logger", () => ({ logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn() } }));
vi.mock("../../escopo", () => ({ filtroLotesDaObra: async () => "obra_id.eq.x" }));

import { getLoteByTicket } from "../queries";

describe("T-224 F4 getLoteByTicket", () => {
  beforeEach(() => vi.clearAllMocks());

  it.each([
    ["%", "\\%"],
    ["TK_01", "TK\\_01"],
    ["a\\b%", "a\\\\b\\%"],
    [" TK-001 ", "TK-001"],
  ])("ticket %j vira padrão literal %j", async (ticket, esperado) => {
    await getLoteByTicket("o1", ticket);
    expect(ilikeMock).toHaveBeenCalledWith("ticket", esperado);
  });
});
