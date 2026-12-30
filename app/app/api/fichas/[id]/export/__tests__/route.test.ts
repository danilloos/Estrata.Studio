/** T-274 S-84 — o 500 do export não devolve `err.message` ao navegador. */
import { describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ logError: vi.fn() }));
vi.mock("@/lib/logger", () => ({ logger: { error: h.logError, warn: vi.fn(), info: vi.fn() } }));
vi.mock("@/lib/rate-limit", () => ({ estourouLimite: () => false, respostaRateLimit: vi.fn() }));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => ({ value: "obra-1" }) }) }));
vi.mock("@/lib/supabase-server", () => ({
  // P-04: a rota pergunta pode_ver_relatorios antes de ler a ficha; aqui o papel vê relatórios.
  createServerClient: async () => ({
    auth: { getUser: async () => ({ data: { user: { id: "u1" } } }) },
    rpc: async () => ({ data: true, error: null }),
  }),
}));
vi.mock("@/lib/amostra_campo/queries", () => ({ amostraDaFicha: async () => ({ material: null, exige: false, amostra: null }) }));
vi.mock("@/lib/ficha/queries", () => ({
  getFichaById: async () => ({ id: "f1", fe_code: "FE17", codigo_exibicao: "F-1", status: "validado" }),
}));
vi.mock("@/lib/export/excel", () => ({
  EXPORTERS: { FE17: async () => { throw new Error("SEGREDO: connection refused 10.0.0.5:5432"); } },
}));

import { GET } from "../route";

describe("GET /api/fichas/[id]/export", () => {
  it("500 com mensagem genérica e erro real só no log", async () => {
    const req = { nextUrl: new URL("http://localhost/api/fichas/f1/export?format=xlsx") };
    const res = await GET(req as never, { params: Promise.resolve({ id: "f1" }) });
    const corpo = JSON.stringify(await res.json());
    expect(res.status).toBe(500);
    expect(corpo).not.toMatch(/SEGREDO|10\.0\.0\.5/);
    expect(h.logError).toHaveBeenCalled();
  });
});
