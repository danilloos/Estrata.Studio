import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { NOME_PRODUTO } from "@/lib/brand";
import { EsperaMarca, LogomarcaAnimada } from "../MarcaEmMovimento";

describe("marca em movimento", () => {
  it("a logomarca da entrada é uma imagem com o nome do produto", () => {
    render(<LogomarcaAnimada size={26} />);
    const logo = screen.getByRole("img", { name: NOME_PRODUTO });
    expect(logo).toHaveAttribute("data-brand-wordmark", "multicolor");
    expect(logo).toHaveAttribute("height", "26");
  });

  it("a espera anuncia o texto e esconde o desenho do leitor de tela", () => {
    render(<EsperaMarca texto="Abrindo o sistema" />);
    const espera = screen.getByRole("status");
    expect(espera).toHaveTextContent("Abrindo o sistema");
    expect(espera.querySelector("svg")).toHaveAttribute("aria-hidden", "true");
  });

  it("com menos movimento a espera e o zebrado ainda dão sinal: clareiam e escurecem", () => {
    const css = readFileSync(join(__dirname, "../../../app/globals.css"), "utf8");
    const menos = css.slice(css.indexOf("@media (prefers-reduced-motion: reduce)"));
    const bloco = menos.slice(0, menos.indexOf("\n}\n"));
    expect(bloco).toContain(".pt-corre");
    expect(bloco).toContain(".zebrado-anda::before");
  });
});
