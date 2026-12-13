import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { NOME_PRODUTO } from "@/lib/brand";
import { BRAND_BARS, BRAND_GOLD, BrandIcon, BrandLockup } from "../BrandMark";

function barras(container: HTMLElement) {
  return Array.from(container.querySelectorAll<SVGPathElement>("path[data-brand-bar]"));
}

describe("BrandIcon — marca das quatro barras", () => {
  it("desenha 4 barras e nenhum anel", () => {
    const { container } = render(<BrandIcon />);
    expect(barras(container)).toHaveLength(4);
    expect(container.querySelectorAll("circle")).toHaveLength(0);
  });

  it("o nome acessível vem da fonte única da marca", () => {
    render(<BrandIcon />);
    expect(screen.getByRole("img", { name: NOME_PRODUTO })).toBeTruthy();
  });

  it("geometria: larguras e alturas decrescem de cima para baixo", () => {
    expect(BRAND_BARS).toEqual([
      [80, 22],
      [61.5, 15.7],
      [44.3, 12.6],
      [29.5, 9.4],
    ]);
    const ws = BRAND_BARS.map(([w]) => w);
    const hs = BRAND_BARS.map(([, h]) => h);
    expect([...ws].sort((a, b) => b - a)).toEqual(ws);
    expect([...hs].sort((a, b) => b - a)).toEqual(hs);
  });

  it("as barras começam alinhadas à esquerda (mesmo x inicial) e descem na ordem", () => {
    const { container } = render(<BrandIcon />);
    const ds = barras(container).map((p) => p.getAttribute("d") ?? "");
    const xs = ds.map((d) => Number(/^M([\d.]+),/.exec(d)?.[1]));
    const ys = ds.map((d) => Number(/^M[\d.]+,([\d.]+)/.exec(d)?.[1]));
    // O primeiro ponto fica a 1,2 do canto (raio do canto esquerdo): x idêntico nas 4.
    expect(new Set(xs).size).toBe(1);
    expect([...ys].sort((a, b) => a - b)).toEqual(ys);
  });

  it("sem animated não marca as barras", () => {
    const { container } = render(<BrandIcon />);
    expect(container.querySelectorAll(".brand-loader-ring")).toHaveLength(0);
  });

  it("com animated marca as 4 barras, com atraso crescente", () => {
    const { container } = render(<BrandIcon animated />);
    const marcadas = Array.from(container.querySelectorAll<SVGPathElement>(".brand-loader-ring"));
    expect(marcadas).toHaveLength(4);
    const atrasos = marcadas.map((p) => parseInt(p.style.animationDelay, 10));
    expect([...atrasos].sort((a, b) => a - b)).toEqual(atrasos);
    expect(new Set(atrasos).size).toBe(4);
  });
});

describe("BrandIcon — variantes por fundo", () => {
  it("multicolor (fundo claro): barra de cima em açafrão, as outras em Forest Ink", () => {
    const { container } = render(<BrandIcon variant="multicolor" />);
    const fills = barras(container).map((p) => p.getAttribute("fill"));
    expect(fills).toEqual([
      "rgb(var(--saffron))",
      "rgb(var(--forest-ink))",
      "rgb(var(--forest-ink))",
      "rgb(var(--forest-ink))",
    ]);
    expect(container.querySelector("svg")?.getAttribute("data-brand-icon")).toBe("multicolor");
  });

  it("reverse (fundo Forest Ink): barra de cima em ouro da marca, as outras em parchment", () => {
    const { container } = render(<BrandIcon variant="reverse" />);
    const fills = barras(container).map((p) => p.getAttribute("fill"));
    expect(fills).toEqual([BRAND_GOLD, "rgb(var(--parchment))", "rgb(var(--parchment))", "rgb(var(--parchment))"]);
    expect(BRAND_GOLD).toBe("#C5973A");
  });

  it("mono: uma cor só, herdada do contexto", () => {
    const { container } = render(<BrandIcon variant="mono" />);
    expect(new Set(barras(container).map((p) => p.getAttribute("fill")))).toEqual(new Set(["currentColor"]));
  });
});

describe("BrandLockup", () => {
  it("traz as 4 barras e o wordmark completo", () => {
    const { container } = render(<BrandLockup />);
    expect(barras(container)).toHaveLength(4);
    expect(container.querySelector('[data-brand-wordmark="full"]')?.textContent).toBe("Estrata.Studio");
  });

  it("repassa animated pro BrandIcon interno", () => {
    const { container } = render(<BrandLockup animated />);
    expect(container.querySelectorAll(".brand-loader-ring")).toHaveLength(4);
  });

  it("sem animated (default) não anima", () => {
    const { container } = render(<BrandLockup />);
    expect(container.querySelectorAll(".brand-loader-ring")).toHaveLength(0);
  });
});

describe("endosso do fabricante (T-213)", () => {
  it("withEndorsement assina 'by vdc.studio', nome em minúsculas", () => {
    const { container } = render(<BrandLockup withEndorsement />);
    const endosso = container.querySelector("[data-endosso-fabricante]");
    expect(endosso?.textContent).toBe("by vdc.studio");
    expect(endosso?.className ?? "").not.toContain("uppercase");
    expect(container.textContent).not.toMatch(/VDC Engenharia/i);
  });

  it("sem withEndorsement não assina", () => {
    const { container } = render(<BrandLockup />);
    expect(container.querySelector("[data-endosso-fabricante]")).toBeNull();
  });
});
