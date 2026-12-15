import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// `renovarJwt` separa recusa de fato (401/403) de indisponibilidade (5xx, outros status, exceção, tempo esgotado).
async function renovarCom(resposta: () => Promise<unknown>) {
  vi.resetModules();
  vi.stubGlobal("fetch", vi.fn(resposta));
  const { renovarJwt } = await import("../auth-client");
  return renovarJwt("sessao");
}

describe("renovarJwt", () => {
  beforeEach(() => vi.stubEnv("NEON_AUTH_BASE_URL", "https://auth.exemplo.test/auth"));
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("200 com token: ok", async () => {
    expect(await renovarCom(async () => ({ ok: true, status: 200, json: async () => ({ token: "t1" }) }))).toEqual({ estado: "ok", jwt: "t1" });
  });

  it.each([401, 403])("%i: recusado (sessão revogada ou inválida)", async (status) => {
    expect(await renovarCom(async () => ({ ok: false, status, json: async () => ({}) }))).toEqual({ estado: "recusado" });
  });

  it.each([500, 502, 503, 504, 429])("%i: indisponível, não derruba a sessão", async (status) => {
    expect(await renovarCom(async () => ({ ok: false, status, json: async () => ({}) }))).toEqual({ estado: "indisponivel" });
  });

  it("exceção de rede: indisponível", async () => {
    expect(await renovarCom(async () => { throw new TypeError("fetch failed"); })).toEqual({ estado: "indisponivel" });
  });

  it("tempo esgotado: indisponível", async () => {
    expect(await renovarCom(async () => { throw new DOMException("timeout", "TimeoutError"); })).toEqual({ estado: "indisponivel" });
  });

  it("200 sem corpo legível: indisponível", async () => {
    expect(await renovarCom(async () => ({ ok: true, status: 200, json: async () => { throw new SyntaxError("x"); } }))).toEqual({ estado: "indisponivel" });
  });
});
