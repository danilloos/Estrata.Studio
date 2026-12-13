import { describe, it, expect, vi, beforeEach } from "vitest";

const h = vi.hoisted(() => ({
  user: { id: "u1" } as { id: string } | null,
  resumo: null as unknown,
  limite: false,
  falha: false,
}));

vi.mock("@/lib/logger", () => ({ logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn() } }));
vi.mock("@/lib/rate-limit", () => ({
  estourouLimite: () => h.limite,
  respostaRateLimit: () => new Response("{}", { status: 429 }),
}));
vi.mock("@/lib/supabase-server", () => ({
  createServerClient: async () => ({ auth: { getUser: async () => ({ data: { user: h.user } }) } }),
}));
vi.mock("@/lib/sondagem/resumo_queries", () => ({
  carregarResumoFuro: async () => {
    if (h.falha) throw new Error("SEGREDO");
    return h.resumo;
  },
}));

import { GET } from "../route";

const ID = "3f0c2c3e-6f1a-4a39-9d58-0a2a7f3b9a11";
const chamar = (id: string) => GET({} as never, { params: Promise.resolve({ id }) });

beforeEach(() => {
  h.user = { id: "u1" };
  h.resumo = { codigo: "SP-01" };
  h.limite = false;
  h.falha = false;
});

describe("GET /api/sondagens/[id]/resumo", () => {
  it("400 para id que não é uuid", async () => {
    expect((await chamar("abc")).status).toBe(400);
  });
  it("401 sem sessão", async () => {
    h.user = null;
    expect((await chamar(ID)).status).toBe(401);
  });
  it("429 acima do limite", async () => {
    h.limite = true;
    expect((await chamar(ID)).status).toBe(429);
  });
  it("404 quando o furo não é visível", async () => {
    h.resumo = null;
    expect((await chamar(ID)).status).toBe(404);
  });
  it("200 com JSON e cache privado de 60 s", async () => {
    const res = await chamar(ID);
    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toBe("private, max-age=60");
    expect(await res.json()).toEqual({ codigo: "SP-01" });
  });
  it("500 genérico sem vazar a mensagem do erro", async () => {
    h.falha = true;
    const res = await chamar(ID);
    expect(res.status).toBe(500);
    expect(JSON.stringify(await res.json())).not.toMatch(/SEGREDO/);
  });
});
