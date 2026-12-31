import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { NOME_PRODUTO } from "@/lib/brand";
import { LOGO_GRANDE, LOGO_PEQUENA, MARCA_AZUL, MARCA_AZUL_CLARO } from "@/lib/marca_desenho";
import { BrandLockup, BrandWordmark } from "../BrandMark";

const cores = (c: HTMLElement) => Array.from(c.querySelectorAll("path")).map((p) => p.getAttribute("fill"));

describe("logomarca", () => {
  it("desenha as letras e o destaque, com o nome da fonte única para o leitor de tela", () => {
    const { container } = render(<BrandWordmark />);
    expect(screen.getByRole("img", { name: NOME_PRODUTO })).toBeInTheDocument();
    expect(Array.from(container.querySelectorAll("path")).map((p) => p.getAttribute("d"))).toEqual([LOGO_PEQUENA.letras, LOGO_PEQUENA.destaque]);
  });

  it("abaixo de 200 px de largura sai sem cortes; dali para cima, com cortes", () => {
    const desenho = (size: number) => render(<BrandWordmark size={size} />).container.querySelector("path")!.getAttribute("d");
    expect(desenho(21)).toBe(LOGO_PEQUENA.letras);
    expect(desenho(22)).toBe(LOGO_GRANDE.letras);
  });

  it.each([
    ["multicolor", MARCA_AZUL],
    ["reverse", MARCA_AZUL_CLARO],
    ["mono", "currentColor"],
  ] as const)("%s: letras na cor do texto e destaque em %s", (variant, destaque) => {
    const { container } = render(<BrandWordmark variant={variant} />);
    expect(cores(container)).toEqual(["currentColor", destaque]);
  });

  it("a letra encosta na borda do quadro: o desenho não corta o último \"o\" quando a largura cai em fração de ponto", () => {
    const { container } = render(<BrandWordmark size={10} variant="mono" />);
    expect(container.querySelector("svg")).toHaveClass("overflow-visible");
  });

  it("só o destaque pulsa, e só quando pedido", () => {
    expect(render(<BrandLockup />).container.querySelectorAll(".brand-loader-ring")).toHaveLength(0);
    const { container } = render(<BrandLockup animated />);
    expect(container.querySelectorAll(".brand-loader-ring")).toHaveLength(1);
    expect(container.querySelectorAll("path")[0].getAttribute("class")).toBeNull();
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
