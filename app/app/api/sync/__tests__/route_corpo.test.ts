/**
 * T-274 A-1/A-2/A-3 — `/api/sync`: autentica e limita ANTES de ler o corpo; corpo com teto de bytes;
 * erro do banco classificado por SQLSTATE. As rotas de foto recusam por Content-Length antes do `formData()`.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  user: { id: "00000000-0000-0000-0000-000000000001" } as { id: string } | null,
  limite: false,
  rpc: vi.fn(),
}));
vi.mock("@/lib/rate-limit", () => ({ estourouLimite: () => h.limite, respostaRateLimit: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => ({ value: "00000000-0000-0000-0000-00000000000a" }) }) }));
vi.mock("@/lib/supabase-server", () => ({
  comMomentoDoRegistro: (_iso: string | undefined, fazer: () => Promise<unknown>) => fazer(),
  createServerClient: async () => ({ auth: { getUser: async () => ({ data: { user: h.user } }) }, rpc: h.rpc }),
}));

import { POST } from "../route";
import { POST as POST_SAIDA } from "../saida-fotos/route";
import { POST as POST_DESCARGA } from "../descarga-fotos/route";

const STATUS = {
  id: "00000000-0000-0000-0000-0000000000f1",
  kind: "lote_status_update",
  targetId: "00000000-0000-0000-0000-000000000011",
  novoStatus: "valido",
  justificativa: "",
  clientUpdatedAt: "2026-11-19T10:00:00.000Z",
};

const post = (body: BodyInit, headers: Record<string, string> = {}) =>
  new Request("http://localhost/api/sync", { method: "POST", body, headers });
const grande = (n: number) => ({ id: STATUS.id, kind: STATUS.kind, justificativa: "x".repeat(n) });

describe("POST /api/sync — ordem e teto do corpo (A-1)", () => {
  beforeEach(() => {
    h.user = { id: "00000000-0000-0000-0000-000000000001" };
    h.limite = false;
    h.rpc.mockReset().mockResolvedValue({ data: true, error: null });
  });

  it("anônimo recebe 401 sem o corpo ser lido", async () => {
    h.user = null;
    const req = post(JSON.stringify(STATUS));
    const json = vi.spyOn(req, "json");
    const text = vi.spyOn(req, "text");
    const res = await POST(req as never);
    expect(res.status).toBe(401);
    expect(json).not.toHaveBeenCalled();
    expect(text).not.toHaveBeenCalled();
    expect(req.bodyUsed).toBe(false);
  });

  it("limite de requisições estourado = 429 sem o corpo ser lido", async () => {
    h.limite = true;
    const req = post(JSON.stringify(STATUS));
    const res = await POST(req as never);
    expect(res.status).toBe(429);
    expect(req.bodyUsed).toBe(false);
  });

  it("corpo acima do teto = 413 com código permanente (o drain marca a op, não repete)", async () => {
    const res = await POST(post(JSON.stringify(grande(2 * 1024 * 1024))) as never);
    const json = (await res.json()) as { ok: boolean; code: string };
    expect(res.status).toBe(413);
    expect(json).toMatchObject({ ok: false, code: "bad_request" });
  });

  it("JSON inválido continua 400 bad_request", async () => {
    const res = await POST(post("{nao-json") as never);
    expect(res.status).toBe(400);
    expect(((await res.json()) as { code: string }).code).toBe("bad_request");
  });
});

describe("POST /api/sync — erro do banco por SQLSTATE (A-3)", () => {
  beforeEach(() => h.rpc.mockReset());

  const enviarComErro = async (error: { code?: string; message: string }) => {
    h.rpc.mockImplementation(async (fn: string) => (fn === "user_has_obra" ? { data: true, error: null } : { data: null, error }));
    const res = await POST(post(JSON.stringify(STATUS)) as never);
    return { status: res.status, json: (await res.json()) as { code: string; error: string } };
  };

  it("42501 = 403 forbidden", async () => {
    expect((await enviarComErro({ code: "42501", message: "x" })).status).toBe(403);
  });
  it("23503 = 400 validation (referência)", async () => {
    expect((await enviarComErro({ code: "23503", message: "x" })).status).toBe(400);
  });
  it("conflito de identificador vem por SQLSTATE 23505, não pelo texto", async () => {
    const r = await enviarComErro({ code: "23505", message: "qualquer texto" });
    expect(r.status).toBe(400);
    expect(r.json.code).toBe("validation");
    expect(r.json.error).toMatch(/conflito de identificador/i);
  });
  it("texto parecido sem SQLSTATE NÃO vira conflito (sem regex na mensagem)", async () => {
    const r = await enviarComErro({ message: "conflito de identificador: x" });
    expect(r.json.error).not.toMatch(/Conflito de identificador: este registro/);
  });
});

describe("rotas de foto — Content-Length antes do formData (A-2)", () => {
  const recusa = async (rota: typeof POST_SAIDA, mb: number) => {
    const formData = vi.fn();
    const req = { headers: new Headers({ "content-length": String(mb * 1024 * 1024) }), url: "http://localhost/x", formData };
    const res = await rota(req as never);
    return { status: res.status, formData };
  };
  it("saida-fotos: 413 acima do teto, sem ler", async () => {
    const r = await recusa(POST_SAIDA, 40);
    expect(r.status).toBe(413);
    expect(r.formData).not.toHaveBeenCalled();
  });
  it("descarga-fotos: 413 acima do teto, sem ler", async () => {
    const r = await recusa(POST_DESCARGA, 40);
    expect(r.status).toBe(413);
    expect(r.formData).not.toHaveBeenCalled();
  });
});
