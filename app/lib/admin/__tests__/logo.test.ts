import { describe, it, expect } from "vitest";
import { validarArquivoLogo } from "../logo";

// T-224 F4 (item 16): o tipo declarado pelo navegador é do cliente e pode mentir.
// O logo é servido na origem do app — vale a assinatura do conteúdo.
const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const JPG = [0xff, 0xd8, 0xff, 0xe0];
const GIF = [...Buffer.from("GIF89a")];
const WEBP = [...Buffer.from("RIFF"), 0, 0, 0, 0, ...Buffer.from("WEBP")];

function fd(bytes: number[] | string, nome: string, tipo: string) {
  const f = new FormData();
  f.append("logo", new File([typeof bytes === "string" ? bytes : new Uint8Array(bytes)], nome, { type: tipo }));
  return f;
}

describe("T-224 F4 validarArquivoLogo — conteúdo, não o tipo declarado", () => {
  it.each([
    [PNG, "image/png", "png"],
    [JPG, "image/jpeg", "jpg"],
    [GIF, "image/gif", "gif"],
    [WEBP, "image/webp", "webp"],
  ])("aceita %#: tipo e extensão saem da assinatura", async (bytes, tipo, ext) => {
    const r = await validarArquivoLogo(fd(bytes, "x.bin", "application/octet-stream"));
    expect(r).toMatchObject({ ok: true, ext, contentType: tipo });
  });

  it("recusa HTML declarado como image/png", async () => {
    const r = await validarArquivoLogo(fd("<html><script>alert(1)</script>", "l.png", "image/png"));
    expect(r.ok).toBe(false);
  });

  it("recusa SVG declarado como image/jpeg", async () => {
    const r = await validarArquivoLogo(fd('<svg xmlns="http://www.w3.org/2000/svg"/>', "l.jpg", "image/jpeg"));
    expect(r.ok).toBe(false);
  });

  it("recusa RIFF que não é WebP (ex.: WAV)", async () => {
    const wav = [...Buffer.from("RIFF"), 0, 0, 0, 0, ...Buffer.from("WAVE")];
    expect((await validarArquivoLogo(fd(wav, "l.webp", "image/webp"))).ok).toBe(false);
  });

  it("recusa sem arquivo e maior que 2 MB", async () => {
    expect((await validarArquivoLogo(new FormData())).ok).toBe(false);
    const grande = [...PNG, ...new Array(2 * 1024 * 1024).fill(0)];
    expect((await validarArquivoLogo(fd(grande, "l.png", "image/png"))).ok).toBe(false);
  });
});
