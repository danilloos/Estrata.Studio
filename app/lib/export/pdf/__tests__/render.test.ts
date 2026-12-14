import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const { lerPublicoMock, warnMock } = vi.hoisted(() => ({ lerPublicoMock: vi.fn(), warnMock: vi.fn() }));
vi.mock("@/lib/neon/storage", async (orig) => ({
  ...(await orig<typeof import("@/lib/neon/storage")>()),
  lerPublico: lerPublicoMock,
}));
vi.mock("@/lib/logger", () => ({ logger: { warn: warnMock, error: vi.fn(), info: vi.fn() } }));

import { APP_URL } from "@/lib/app-url";
import { resolveLogoDataUri } from "../render";

/**
 * resolveLogoDataUri (T-100) — nunca lança, mesmo padrão "nunca lança" do
 * resto do projeto. Uma logo fora do ar não pode derrubar o laudo inteiro
 * (renderToBuffer falharia o Document inteiro se a URL remota não
 * respondesse durante a renderização do react-pdf).
 *
 * D-01 (2026-12): `tenant.logo_url` é caminho relativo (`/api/arquivos/publico/…`), que o `fetch`
 * do Node recusa. Agora o arquivo é lido pelo módulo de armazenamento (o mesmo da rota pública),
 * sem `fetch` e sem passar por endereço vindo do banco. Só se aceita esse caminho, relativo ou
 * absoluto na origem do próprio app; qualquer outro endereço é recusado (sem requisição).
 */
describe("resolveLogoDataUri", () => {
  const fetchMock = vi.fn();
  const bytes = new Uint8Array([1, 2, 3, 4]);
  const dataUri = `data:image/png;base64,${Buffer.from(bytes).toString("base64")}`;
  const resposta = (tipo: string | null) =>
    new Response(bytes, { status: 200, headers: tipo ? { "Content-Type": tipo } : {} });

  beforeEach(() => {
    fetchMock.mockReset();
    lerPublicoMock.mockReset();
    warnMock.mockReset();
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("null/undefined → undefined, sem ler nada", async () => {
    expect(await resolveLogoDataUri(null)).toBeUndefined();
    expect(await resolveLogoDataUri(undefined)).toBeUndefined();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(lerPublicoMock).not.toHaveBeenCalled();
  });

  it("caminho relativo com ?v= → lê pelo armazenamento e devolve data URI", async () => {
    lerPublicoMock.mockResolvedValue(resposta("image/png"));
    const uri = await resolveLogoDataUri("/api/arquivos/publico/tenant-logos/t1/logo.png?v=123");
    expect(uri).toBe(dataUri);
    expect(lerPublicoMock).toHaveBeenCalledWith("tenant-logos", "t1/logo.png");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("URL absoluta na origem do próprio app → mesmo caminho, sem fetch", async () => {
    lerPublicoMock.mockResolvedValue(resposta("image/png"));
    const uri = await resolveLogoDataUri(`${APP_URL}/api/arquivos/publico/tenant-logos/t1/logo.png?v=1`);
    expect(uri).toBe(dataUri);
    expect(lerPublicoMock).toHaveBeenCalledWith("tenant-logos", "t1/logo.png");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each([
    ["host de terceiros", "https://cdn.example.com/api/arquivos/publico/tenant-logos/t1/logo.png"],
    ["endereço interno", "http://169.254.169.254/latest/meta-data"],
    ["localhost em outra porta", "http://localhost:9/api/arquivos/publico/tenant-logos/t1/logo.png"],
    ["caminho fora da rota pública", "/api/fichas/123/export"],
    ["relativa sem barra inicial", "api/arquivos/publico/tenant-logos/t1/logo.png"],
    ["protocolo-relativa", "//evil.example/api/arquivos/publico/tenant-logos/t1/logo.png"],
  ])("recusa %s: sem requisição, sem logo, motivo no log", async (_n, url) => {
    expect(await resolveLogoDataUri(url)).toBeUndefined();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(lerPublicoMock).not.toHaveBeenCalled();
    expect(warnMock).toHaveBeenCalled();
  });

  it("arquivo ausente no armazenamento (null) → undefined, com motivo no log", async () => {
    lerPublicoMock.mockResolvedValue(null);
    expect(await resolveLogoDataUri("/api/arquivos/publico/tenant-logos/t1/logo.png")).toBeUndefined();
    expect(warnMock).toHaveBeenCalled();
  });

  it("tipo que não é imagem raster (ex.: svg, html) → undefined", async () => {
    lerPublicoMock.mockResolvedValue(resposta("image/svg+xml"));
    expect(await resolveLogoDataUri("/api/arquivos/publico/tenant-logos/t1/logo.svg")).toBeUndefined();
    lerPublicoMock.mockResolvedValue(resposta("text/html"));
    expect(await resolveLogoDataUri("/api/arquivos/publico/tenant-logos/t1/logo.png")).toBeUndefined();
  });

  it("armazenamento lança (fora do ar) → undefined, não propaga", async () => {
    lerPublicoMock.mockRejectedValue(new Error("storage down"));
    expect(await resolveLogoDataUri("/api/arquivos/publico/tenant-logos/t1/logo.png")).toBeUndefined();
    expect(warnMock).toHaveBeenCalled();
  });

  it("caminho com .. é recusado (não sai do bucket)", async () => {
    lerPublicoMock.mockRejectedValue(new Error("[storage] caminho inválido"));
    expect(await resolveLogoDataUri("/api/arquivos/publico/tenant-logos/../x/logo.png")).toBeUndefined();
  });
});
