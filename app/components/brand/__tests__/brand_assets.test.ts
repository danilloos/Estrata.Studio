/**
 * Ativos de marca (PNG) gerados por `scripts/gen-brand-icons.mjs`: tamanhos
 * certos, arquivos do desenho antigo (anéis) ausentes e geometria do gerador
 * igual à do componente.
 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it, expect } from "vitest";
import { BRAND_BARS, BRAND_GOLD } from "../BrandMark";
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
      name: "Estrata.Studio — Rastreabilidade de Pavimentação",
      short_name: "Estrata.Studio",
      description:
        "Rastreabilidade e controle tecnológico de pavimento asfáltico. Ensaios de campo e laboratório, lotes de CBUQ e qualidade, com operação offline em campo. Estrata.Studio by vdc.studio.",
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

describe("gerador de ícones", () => {
  const src = readFileSync(join(APP, "scripts/gen-brand-icons.mjs"), "utf8");

  it("usa a mesma geometria e o mesmo ouro do componente", () => {
    for (const [w, h] of BRAND_BARS) expect(src).toContain(`[${w}, ${h}]`);
    expect(src.toUpperCase()).toContain(BRAND_GOLD.toUpperCase());
  });

  it("não desenha anéis", () => {
    expect(src).not.toMatch(/<circle|ellipse/);
  });
});
