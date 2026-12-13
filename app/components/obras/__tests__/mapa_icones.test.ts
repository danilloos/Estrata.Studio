import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { nomeImagem, registrarIcones } from "../mapa_icones";

const ctx2d = () => ({
  beginPath: vi.fn(), arc: vi.fn(), fill: vi.fn(), stroke: vi.fn(), save: vi.fn(), restore: vi.fn(),
  translate: vi.fn(), scale: vi.fn(), clearRect: vi.fn(),
  getImageData: () => ({ width: 64, height: 64, data: new Uint8ClampedArray(64 * 64 * 4) }),
  fillStyle: "", strokeStyle: "", lineWidth: 0, lineCap: "", lineJoin: "",
});

describe("registrarIcones (T-212)", () => {
  const original = HTMLCanvasElement.prototype.getContext;
  beforeEach(() => {
    (globalThis as { Path2D?: unknown }).Path2D = class {};
    HTMLCanvasElement.prototype.getContext = vi.fn(() => ctx2d()) as never;
  });
  afterEach(() => {
    HTMLCanvasElement.prototype.getContext = original;
  });

  it("registra tipo × situação e camada × cor da camada", () => {
    const map = { hasImage: vi.fn(() => false), addImage: vi.fn() };
    registrarIcones(map as never);
    const nomes = map.addImage.mock.calls.map((c) => c[0]);
    expect(nomes).toEqual(expect.arrayContaining([nomeImagem("oae", "ativo"), nomeImagem("obra", "encerrado"), nomeImagem("furo", "furos")]));
    expect(map.addImage.mock.calls[0][2]).toEqual({ pixelRatio: 2 });
  });
  it("idempotente: imagem já presente não é readicionada", () => {
    const map = { hasImage: vi.fn(() => true), addImage: vi.fn() };
    registrarIcones(map as never);
    expect(map.addImage).not.toHaveBeenCalled();
  });
  it("sem canvas 2D não lança e não adiciona", () => {
    HTMLCanvasElement.prototype.getContext = vi.fn(() => null) as never;
    const map = { hasImage: vi.fn(() => false), addImage: vi.fn() };
    expect(() => registrarIcones(map as never)).not.toThrow();
    expect(map.addImage).not.toHaveBeenCalled();
  });
  it("traço escuro nos discos claros de situação, branco nos discos escuros de camada (contraste ≥ 3:1)", () => {
    const tracos: Record<string, string> = {};
    let atual = "";
    const ctx = { ...ctx2d(), stroke: vi.fn(function (this: { strokeStyle: string }) { tracos[atual] = this.strokeStyle; }) };
    HTMLCanvasElement.prototype.getContext = vi.fn(() => ctx) as never;
    const map = { hasImage: vi.fn((nome: string) => { atual = nome; return false; }), addImage: vi.fn() };
    registrarIcones(map as never);
    expect(tracos[nomeImagem("oae", "ativo")]).toBe("#001f1f");
    expect(tracos[nomeImagem("obra", "pausado")]).toBe("#001f1f");
    expect(tracos[nomeImagem("furo", "furos")]).toBe("#FFFFFF");
  });
  it("nomeImagem", () => {
    expect(nomeImagem("oae", "ativo")).toBe("t212-oae-ativo");
  });
});
