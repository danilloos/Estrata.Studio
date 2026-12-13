/**
 * T-114 — cadeia de redirect do resolvedor de link do Google Maps.
 *
 * Antes, `redirect: "follow"` fazia o runtime percorrer a cadeia inteira e só
 * então checar a URL final: um encurtador apontando para host interno já
 * tinha SIDO requisitado quando a validação reprovava. SSRF cego — resposta
 * descartada, 422 correto, mas a requisição saía do IP do serviço.
 *
 * O teste central é `fetch` NÃO ter sido chamado com o host interno.
 */

import { describe, it, expect, vi, beforeEach } from "vitest";

const estourouLimiteMock = vi.fn(() => false);
vi.mock("@/lib/rate-limit", () => ({
  estourouLimite: (...a: unknown[]) => estourouLimiteMock(...(a as [])),
  respostaRateLimit: () => new Response(null, { status: 429 }),
}));
vi.mock("@/lib/supabase-server", () => ({
  createServerClient: async () => ({
    auth: { getUser: async () => ({ data: { user: { id: "u-1" } } }) },
  }),
}));
vi.mock("@/lib/logger", () => ({
  logger: { warn: vi.fn(), error: vi.fn() },
}));

import { POST } from "../route";

const fetchMock = vi.fn();
vi.stubGlobal("fetch", fetchMock);

function req(url: string) {
  return { headers: new Headers(), json: async () => ({ url }) } as never;
}

/** Resposta de redirect (3xx + Location). */
function redirect(location: string) {
  return {
    status: 301,
    headers: { get: (h: string) => (h === "location" ? location : null) },
  };
}

/** Resposta final (200, sem Location). */
function ok() {
  return { status: 200, headers: { get: () => null } };
}

beforeEach(() => {
  fetchMock.mockReset();
  estourouLimiteMock.mockReturnValue(false);
});

describe("POST /api/mapas/resolver-coordenadas — SSRF por cadeia de redirect", () => {
  it("NÃO requisita o host interno quando o encurtador redireciona pra lá", async () => {
    fetchMock.mockResolvedValueOnce(
      redirect("http://169.254.169.254/latest/meta-data/")
    );

    const res = await POST(req("https://maps.app.goo.gl/abc123"));

    expect(res.status).toBe(422);
    // O ponto do fix: exatamente 1 fetch (o encurtador, que está na
    // allowlist). O hop malicioso é barrado ANTES de sair.
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const urlsChamadas = fetchMock.mock.calls.map((c) => String(c[0]));
    expect(urlsChamadas.some((u) => u.includes("169.254.169.254"))).toBe(false);
  });

  it("resolve `Location` relativo contra o hop atual antes de validar", async () => {
    // Sem resolver contra a base, um `/..` escaparia da checagem de host.
    fetchMock.mockResolvedValueOnce(redirect("/maps/@-23.5,-46.6,15z"));
    fetchMock.mockResolvedValueOnce(ok());

    const res = await POST(req("https://maps.app.goo.gl/abc123"));
    const body = await res.json();

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(String(fetchMock.mock.calls[1][0])).toBe(
      "https://maps.app.goo.gl/maps/@-23.5,-46.6,15z"
    );
    expect(body.ok).toBe(true);
  });

  it("usa `redirect: manual` — nunca deixa o runtime seguir sozinho", async () => {
    fetchMock.mockResolvedValueOnce(ok());

    // Link curto SEM coordenadas na própria URL: a rota tem um atalho que
    // devolve na hora quando já dá pra parsear, e aí não haveria fetch.
    await POST(req("https://maps.app.goo.gl/abc123"));

    expect(fetchMock.mock.calls[0][1]).toMatchObject({ redirect: "manual" });
  });

  it("corta cadeia longa demais em vez de seguir indefinidamente", async () => {
    fetchMock.mockResolvedValue(redirect("https://maps.app.goo.gl/proximo"));

    const res = await POST(req("https://maps.app.goo.gl/abc123"));

    expect(res.status).toBe(422);
    expect(fetchMock.mock.calls.length).toBeLessThanOrEqual(5);
  });

  it("rejeita host fora da allowlist sem nenhum fetch", async () => {
    const res = await POST(req("https://evil.example.com/x"));

    expect(res.status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
