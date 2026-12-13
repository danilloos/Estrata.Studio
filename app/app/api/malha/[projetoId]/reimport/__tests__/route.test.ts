/** T-274 A-2 — `reimport` recusa upload grande pelo Content-Length, sem chamar `formData()`. */
import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/rate-limit", () => ({ estourouLimite: () => false, respostaRateLimit: vi.fn() }));
vi.mock("@/lib/supabase-server", () => ({
  createServerClient: async () => ({ auth: { getUser: async () => ({ data: { user: { id: "u1" } } }) } }),
}));
vi.mock("@/lib/malha/reimport", () => ({ reimportarPlanilha: vi.fn() }));

import { POST } from "../route";

describe("POST /api/malha/[projetoId]/reimport", () => {
  it("413 pelo Content-Length, sem ler o corpo", async () => {
    const formData = vi.fn();
    const req = { headers: new Headers({ "content-length": String(50 * 1024 * 1024) }), url: "http://localhost/x", formData };
    const res = await POST(req as never, { params: Promise.resolve({ projetoId: "p" }) });
    expect(res.status).toBe(413);
    expect(formData).not.toHaveBeenCalled();
  });
});
