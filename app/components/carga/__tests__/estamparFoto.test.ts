import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { estamparFoto } from "../estamparFoto";

/**
 * jsdom não tem canvas: getContext/toBlob/createImageBitmap/Image são simulados para conferir o
 * CAMINHO da logo (mesma origem entra; outra origem não; canvas "tainted" refaz com texto).
 */
const ORIGEM = "https://app-exemplo.onrender.com";
const LINHAS = ["01/12/2026 15:24 (Brasília)", "Placa ABC1D23"];

let ctx: Record<string, ReturnType<typeof vi.fn> | string | number>;
let toBlobFalhaComImagem = false;
let imagensCriadas: string[] = [];
let ultimoDesenhoTeveLogo = false;

class FakeImage {
  onload: (() => void) | null = null;
  onerror: (() => void) | null = null;
  naturalWidth = 400;
  naturalHeight = 200;
  set src(v: string) {
    imagensCriadas.push(v);
    setTimeout(() => this.onload?.(), 0);
  }
}

beforeEach(() => {
  imagensCriadas = [];
  toBlobFalhaComImagem = false;
  ultimoDesenhoTeveLogo = false;
  ctx = {
    drawImage: vi.fn((img: unknown) => {
      if (img instanceof FakeImage) ultimoDesenhoTeveLogo = true;
    }),
    fillRect: vi.fn(),
    fillText: vi.fn(),
    measureText: vi.fn(() => ({ width: 120 })),
    fillStyle: "", font: "", textBaseline: "",
  };
  vi.stubGlobal("Image", FakeImage);
  vi.stubGlobal("createImageBitmap", vi.fn(async () => ({ width: 1600, height: 1200, close: vi.fn() })));
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(() => {
    ultimoDesenhoTeveLogo = false;
    return ctx as unknown as CanvasRenderingContext2D;
  });
  vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation(function (cb: BlobCallback) {
    if (toBlobFalhaComImagem && ultimoDesenhoTeveLogo) throw new DOMException("tainted", "SecurityError");
    cb(new Blob(["jpeg"], { type: "image/jpeg" }));
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const ORIGINAL = new Blob(["x"], { type: "image/jpeg" });

describe("estamparFoto", () => {
  it("logo da mesma origem entra no canvas e as linhas são escritas; devolve JPEG", async () => {
    const f = await estamparFoto(ORIGINAL, LINHAS, { tipo: "imagem", url: "/api/arquivos/publico/tenant-logos/t/l.png" }, "Rota", ORIGEM);
    expect(f.type).toBe("image/jpeg");
    expect(imagensCriadas).toEqual(["/api/arquivos/publico/tenant-logos/t/l.png"]);
    const textos = (ctx.fillText as ReturnType<typeof vi.fn>).mock.calls.map((c) => c[0]);
    expect(textos).toEqual(LINHAS);
  });

  it("logo de OUTRA origem nem é carregada: usa o nome da concessão em texto", async () => {
    await estamparFoto(ORIGINAL, LINHAS, { tipo: "imagem", url: "https://x.supabase.co/l.png" }, "Concessão Exemplo", ORIGEM);
    expect(imagensCriadas).toEqual([]);
    expect((ctx.fillText as ReturnType<typeof vi.fn>).mock.calls.map((c) => c[0])).toContain("Concessão Exemplo");
  });

  it("canvas 'tainted' na exportação com a logo: refaz a estampa com o texto e exporta", async () => {
    toBlobFalhaComImagem = true;
    const f = await estamparFoto(ORIGINAL, LINHAS, { tipo: "imagem", url: "/logo.png" }, "Rota", ORIGEM);
    expect(f.type).toBe("image/jpeg");
    expect((ctx.fillText as ReturnType<typeof vi.fn>).mock.calls.map((c) => c[0])).toContain("Rota");
  });

  it("4b-c: navegador sem createImageBitmap: carrega a foto por <img> + URL de objeto e grava", async () => {
    vi.stubGlobal("createImageBitmap", undefined);
    const criar = vi.fn(() => "blob:foto");
    const revogar = vi.fn();
    vi.stubGlobal("URL", Object.assign(Object.create(URL), URL, { createObjectURL: criar, revokeObjectURL: revogar }));
    const f = await estamparFoto(ORIGINAL, LINHAS, { tipo: "texto", texto: "Rota" }, "Rota", ORIGEM);
    expect(f.type).toBe("image/jpeg");
    expect(criar).toHaveBeenCalledWith(ORIGINAL);
    expect(imagensCriadas).toContain("blob:foto");
    expect(revogar).toHaveBeenCalledWith("blob:foto");
  });

  it("sem logo (texto): escreve o nome", async () => {
    await estamparFoto(ORIGINAL, LINHAS, { tipo: "texto", texto: "Concessão X" }, "ignorado", ORIGEM);
    expect((ctx.fillText as ReturnType<typeof vi.fn>).mock.calls[0][0]).toBe("Concessão X");
  });
});
