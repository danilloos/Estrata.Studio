/**
 * T-208 — a rota repassa o que `importarMarcos` devolve; em particular
 * `obrasRenomeadas`, que a tela de implantação mostra (do último lote) para avisar o usuário.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("@/lib/rate-limit", () => ({
  estourouLimite: () => false,
  respostaRateLimit: () => new Response(null, { status: 429 }),
}));
vi.mock("@/lib/supabase-server", () => ({
  createServerClient: async () => ({
    auth: { getUser: async () => ({ data: { user: { id: "u-1" } } }) },
  }),
}));

const importarMock = vi.fn();
vi.mock("@/lib/malha/importar", () => ({
  importarMarcos: (...a: unknown[]) => importarMock(...a),
}));

import { POST } from "../route";

const PROJETO_ID = "33333333-3333-3333-3333-333333333333";
const params = { params: Promise.resolve({ projetoId: PROJETO_ID }) };
const req = () =>
  new Request("http://localhost/api/malha/x/importar", { method: "POST", body: JSON.stringify({ marcos: [], final: true }) });

beforeEach(() => vi.clearAllMocks());

describe("POST /api/malha/[projetoId]/importar", () => {
  it("sucesso devolve gravados e obrasRenomeadas", async () => {
    importarMock.mockResolvedValue({ ok: true, gravados: 10, obrasRenomeadas: 4 });
    const res = await POST(req(), params);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ gravados: 10, obrasRenomeadas: 4 });
    expect(importarMock).toHaveBeenCalledWith(PROJETO_ID, { marcos: [], final: true });
  });

  it("T-281: repassa o aviso da hierarquia ao navegador", async () => {
    importarMock.mockResolvedValue({ ok: true, gravados: 10, obrasRenomeadas: 4, aviso: "aviso x" });
    const res = await POST(req(), params);
    expect(await res.json()).toEqual({ gravados: 10, obrasRenomeadas: 4, aviso: "aviso x" });
  });

  it("falha mantém status e mensagem", async () => {
    importarMock.mockResolvedValue({ ok: false, status: 403, erro: "Concessão fora do seu cliente." });
    const res = await POST(req(), params);
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: "Concessão fora do seu cliente." });
  });
});
