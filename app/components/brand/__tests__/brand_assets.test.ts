/**
 * Ativos de marca (PNG) gerados por `scripts/gen-brand-icons.mjs`: tamanhos
 * certos, arquivos do desenho antigo (anéis) ausentes e o mesmo desenho nas
 * telas, no gerador e na página estática.
 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import sharp from "sharp";
import { describe, it, expect } from "vitest";
import { SIMBOLO_DENTRO, SIMBOLO_FORA } from "@/lib/marca_desenho";
import manifest from "@/app/manifest";
import { CHART_COLORS } from "@/lib/theme/chart-colors";

const APP = join(__dirname, "../../..");

/** Largura e altura lidas do bloco IHDR do PNG (sem dependência de imagem). */
function tamanhoPng(rel: string): [number, number] {
  const b = readFileSync(join(APP, rel));
  expect(b.subarray(1, 4).toString("ascii")).toBe("PNG");
  return [b.readUInt32BE(16), b.readUInt32BE(20)];
}

describe("ícones e lockup gerados", () => {
  it.each([
    ["public/brand/icons/favicon-32.png", 32],
    ["public/brand/icons/apple-touch-icon.png", 180],
    ["public/brand/icons/icon-192.png", 192],
    ["public/brand/icons/icon-512.png", 512],
    ["public/brand/icons/icon-maskable-512.png", 512],
  ])("%s mede %i x %i", (rel, lado) => {
    expect(tamanhoPng(rel)).toEqual([lado, lado]);
  });

  it("o lockup do e-mail mede 900 x 200", () => {
    expect(tamanhoPng("public/brand/pavicycle-studio-lockup.png")).toEqual([900, 200]);
  });

  // Ordem do dono (2026-12-27): aplicação de marca é sempre PNG de fundo transparente. O apple-touch e o maskable
  // ficam de fora: são o quadrado azul inteiro, e o celular pinta de preto o que for transparente.
  it.each([
    "public/brand/grafismo-email.png",
    "public/brand/pavicycle-studio-lockup.png",
    "public/brand/icons/favicon-32.png",
    "public/brand/icons/icon-192.png",
    "public/brand/icons/icon-512.png",
    "public/brand/situacao/andamento.png",
    "public/brand/situacao/reprovado.png",
    "public/brand/situacao/previsto.png",
  ])("%s tem fundo transparente", async (rel) => {
    const { data, info } = await sharp(join(APP, rel)).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    let vazios = 0;
    for (let i = 3; i < data.length; i += info.channels) if (data[i] === 0) vazios++;
    expect(vazios).toBeGreaterThan(0);
  });

  it("a logomarca do e-mail é quase toda fundo transparente, com contorno branco para tema escuro forçado", async () => {
    const { data } = await sharp(join(APP, "public/brand/pavicycle-studio-lockup.png")).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    let vazios = 0;
    let brancos = 0;
    for (let i = 0; i < data.length; i += 4) {
      if (data[i + 3] === 0) vazios++;
      else if (data[i + 3] === 255 && data[i] > 250 && data[i + 1] > 250 && data[i + 2] > 250) brancos++;
    }
    expect(vazios / (data.length / 4)).toBeGreaterThan(0.5);
    expect(brancos).toBeGreaterThan(1000);
  });

  it("o logotipo antigo dos anéis não existe mais", () => {
    expect(existsSync(join(APP, "public/brand/pavicycle-logo.png"))).toBe(false);
    expect(existsSync(join(APP, "scripts/gen-brand-icons.py"))).toBe(false);
  });

  // O manifesto agora é a rota `app/manifest.ts` (gerada de `lib/brand.ts`); o JSON estático saiu de `public/`.
  it("o manifest (rota gerada) aponta só para ícones que existem", () => {
    expect(existsSync(join(APP, "public/manifest.webmanifest"))).toBe(false);
    for (const ic of manifest().icons ?? []) expect(existsSync(join(APP, "public", ic.src))).toBe(true);
  });

  it("o manifest gerado tem o mesmo conteúdo do JSON estático anterior (marca padrão)", () => {
    expect(manifest()).toEqual({
      name: "PaviTrack.Studio — Rastreabilidade de Pavimentação",
      short_name: "PaviTrack.Studio",
      description:
        "Rastreabilidade e controle tecnológico de pavimento asfáltico. Ensaios de campo e laboratório, lotes de CBUQ e qualidade, com operação offline em campo. PaviTrack.Studio by vdc.studio.",
      id: "/",
      start_url: "/home",
      scope: "/",
      display: "standalone",
      orientation: "any",
      background_color: CHART_COLORS.parchment,
      theme_color: CHART_COLORS.forestInk,
      lang: "pt-BR",
      icons: [
        { src: "/brand/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
        { src: "/brand/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
        { src: "/brand/icons/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
      ],
    });
  });
});

describe("um desenho só", () => {
  it("o gerador lê o desenho das telas", () => {
    expect(readFileSync(join(APP, "scripts/gen-brand-icons.mjs"), "utf8")).toContain('from "../lib/marca_desenho.ts"');
  });

  it("a página sem conexão repete o mesmo símbolo", () => {
    const html = readFileSync(join(APP, "public/offline.html"), "utf8");
    expect(html).toContain(SIMBOLO_FORA);
    expect(html).toContain(SIMBOLO_DENTRO);
  });

  it("a etiqueta impressa pelo aplicativo de campo repete o mesmo símbolo", () => {
    const xml = readFileSync(join(APP, "../movel/android/app/src/main/res/drawable/simbolo.xml"), "utf8");
    expect(xml).toContain(`"${SIMBOLO_FORA}"`);
    expect(xml).toContain(`"${SIMBOLO_DENTRO}"`);
  });
});
