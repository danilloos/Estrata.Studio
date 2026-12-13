import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { resolveLogoDataUri } from "../render";

/**
 * resolveLogoDataUri (T-100) — nunca lança, mesmo padrão "nunca lança" do
 * resto do projeto. Uma logo fora do ar não pode derrubar o laudo inteiro
 * (renderToBuffer falharia o Document inteiro se a URL remota não
 * respondesse durante a renderização do react-pdf).
 */
describe("resolveLogoDataUri", () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("null/undefined → undefined, sem chamar fetch", async () => {
    expect(await resolveLogoDataUri(null)).toBeUndefined();
    expect(await resolveLogoDataUri(undefined)).toBeUndefined();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("fetch ok + content-type image/* → data URI base64", async () => {
    const bytes = new Uint8Array([1, 2, 3, 4]);
    fetchMock.mockResolvedValue({
      ok: true,
      headers: { get: () => "image/png" },
      arrayBuffer: async () => bytes.buffer,
    });
    const uri = await resolveLogoDataUri("https://cdn.example.com/logo.png");
    expect(uri).toBe(`data:image/png;base64,${Buffer.from(bytes).toString("base64")}`);
  });

  it("fetch não-ok (404/500) → undefined, não lança", async () => {
    fetchMock.mockResolvedValue({ ok: false, status: 404, headers: { get: () => null } });
    const uri = await resolveLogoDataUri("https://cdn.example.com/missing.png");
    expect(uri).toBeUndefined();
  });

  it("content-type não é imagem (ex.: text/html de uma pagina de erro) → undefined", async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      headers: { get: () => "text/html" },
      arrayBuffer: async () => new ArrayBuffer(0),
    });
    const uri = await resolveLogoDataUri("https://cdn.example.com/logo.png");
    expect(uri).toBeUndefined();
  });

  it("fetch lança (rede fora do ar) → undefined, não propaga", async () => {
    fetchMock.mockRejectedValue(new Error("network down"));
    const uri = await resolveLogoDataUri("https://cdn.example.com/logo.png");
    expect(uri).toBeUndefined();
  });
});
