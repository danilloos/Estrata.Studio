/**
 * T-177: a rota serve arquivo na ORIGEM do app, sem sessão. Só imagem raster
 * passa; o resto (HTML, SVG, tipo ausente) vira 404 — senão um logo HTML é
 * XSS armazenado contra quem abrir o link.
 */

import { beforeEach, describe, expect, it, vi } from "vitest";

const { lerPublicoMock } = vi.hoisted(() => ({ lerPublicoMock: vi.fn() }));
vi.mock("@/lib/neon/storage", async (orig) => ({
  ...(await orig<typeof import("@/lib/neon/storage")>()),
  lerPublico: lerPublicoMock,
}));

import { GET } from "../route";

function chamar(path: string[]) {
  return GET(new Request("http://x/api/arquivos/publico"), { params: Promise.resolve({ path }) });
}

function objeto(tipo: string | null) {
  return new Response("conteudo", { status: 200, headers: tipo ? { "Content-Type": tipo } : {} });
}

beforeEach(() => lerPublicoMock.mockReset());

describe("GET /api/arquivos/publico", () => {
  it("serve imagem raster com nosniff e CSP sandbox", async () => {
    lerPublicoMock.mockResolvedValue(objeto("image/png"));
    const res = await chamar(["tenant-logos", "t1", "logo.png"]);
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toBe("image/png");
    expect(res.headers.get("X-Content-Type-Options")).toBe("nosniff");
    expect(res.headers.get("Content-Security-Policy")).toContain("sandbox");
  });

  it.each(["text/html", "image/svg+xml", "text/html; charset=utf-8", null])(
    "recusa objeto com Content-Type %s",
    async (tipo) => {
      lerPublicoMock.mockResolvedValue(objeto(tipo));
      const res = await chamar(["tenant-logos", "t1", "logo.html"]);
      expect(res.status).toBe(404);
    }
  );

  it("objeto inexistente = 404", async () => {
    lerPublicoMock.mockResolvedValue(null);
    expect((await chamar(["tenant-logos", "t1", "x.png"])).status).toBe(404);
  });
});
