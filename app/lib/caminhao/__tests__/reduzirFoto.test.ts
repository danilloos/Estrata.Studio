import { describe, it, expect, vi, afterEach } from "vitest";
import { dimensoesReduzidas, reduzirFoto, LADO_MAX_PX, QUALIDADE_JPEG } from "../reduzirFoto";

describe("dimensoesReduzidas", () => {
  it("foto dentro do limite não muda", () => {
    expect(dimensoesReduzidas(2000, 1500)).toBeNull();
    expect(dimensoesReduzidas(800, 600)).toBeNull();
  });
  it("lado maior vai a 2000 px mantendo a proporção", () => {
    expect(dimensoesReduzidas(4000, 3000)).toEqual({ w: 2000, h: 1500 });
    expect(dimensoesReduzidas(3000, 4000)).toEqual({ w: 1500, h: 2000 });
  });
  it("constantes pedidas: 2000 px, qualidade 0,85", () => {
    expect(LADO_MAX_PX).toBe(2000);
    expect(QUALIDADE_JPEG).toBe(0.85);
  });
});

describe("reduzirFoto", () => {
  const original = document.createElement.bind(document);
  afterEach(() => {
    vi.restoreAllMocks();
    // @ts-expect-error limpeza do stub
    delete globalThis.createImageBitmap;
  });

  const grande = () => new File([new Uint8Array(3 * 1024 * 1024)], "IMG_1.HEIC.png", { type: "image/png" });

  it("sem createImageBitmap (jsdom, navegador antigo) devolve o arquivo como está", async () => {
    const f = grande();
    expect(await reduzirFoto(f)).toBe(f);
  });

  it("imagem que não decodifica devolve o arquivo original", async () => {
    globalThis.createImageBitmap = vi.fn().mockRejectedValue(new Error("x")) as never;
    const f = grande();
    expect(await reduzirFoto(f)).toBe(f);
  });

  it("foto pequena e leve não é recodificada", async () => {
    globalThis.createImageBitmap = vi.fn().mockResolvedValue({ width: 1200, height: 900, close: vi.fn() }) as never;
    const f = new File([new Uint8Array(500_000)], "p.jpg", { type: "image/jpeg" });
    expect(await reduzirFoto(f)).toBe(f);
  });

  it("foto grande vira JPEG de até 2000 px, qualidade 0,85, nome .jpg", async () => {
    globalThis.createImageBitmap = vi.fn().mockResolvedValue({ width: 4000, height: 3000, close: vi.fn() }) as never;
    const drawImage = vi.fn();
    const fillRect = vi.fn();
    const ctx = { fillStyle: "", fillRect, drawImage };
    const toBlob = vi.fn((cb: (b: Blob | null) => void) => cb(new Blob([new Uint8Array(900_000)], { type: "image/jpeg" })));
    const canvas = { width: 0, height: 0, getContext: () => ctx, toBlob } as unknown as HTMLCanvasElement;
    vi.spyOn(document, "createElement").mockImplementation((tag: string) =>
      tag === "canvas" ? canvas : original(tag)
    );
    const r = await reduzirFoto(grande());
    expect(canvas.width).toBe(2000);
    expect(canvas.height).toBe(1500);
    expect(toBlob).toHaveBeenCalledWith(expect.any(Function), "image/jpeg", 0.85);
    expect(r.type).toBe("image/jpeg");
    expect(r.name).toBe("IMG_1.HEIC.jpg");
    expect(r.size).toBe(900_000);
    // PNG com transparência viraria fundo preto em JPEG: pinta de branco antes de desenhar
    expect(ctx.fillStyle).toBe("#ffffff");
    expect(fillRect).toHaveBeenCalledWith(0, 0, 2000, 1500);
    expect(fillRect.mock.invocationCallOrder[0]).toBeLessThan(drawImage.mock.invocationCallOrder[0]);
  });

  it("se o JPEG sair maior que o original, mantém o original", async () => {
    globalThis.createImageBitmap = vi.fn().mockResolvedValue({ width: 4000, height: 3000, close: vi.fn() }) as never;
    const canvas = {
      getContext: () => ({ fillStyle: "", fillRect: vi.fn(), drawImage: vi.fn() }),
      toBlob: (cb: (b: Blob | null) => void) => cb(new Blob([new Uint8Array(5 * 1024 * 1024)])),
    } as unknown as HTMLCanvasElement;
    vi.spyOn(document, "createElement").mockImplementation((tag: string) => (tag === "canvas" ? canvas : original(tag)));
    const f = grande();
    expect(await reduzirFoto(f)).toBe(f);
  });
});
