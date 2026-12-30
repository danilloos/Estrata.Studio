import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { CHART_COLORS } from "../chart-colors";
import { contrastRatio, hexToRgb, type Rgb } from "../contraste";

const css = readFileSync(join(process.cwd(), "app/globals.css"), "utf8");

/** Valor pintado de um token em canais ("R G B") do `:root`. */
function token(nome: string): Rgb {
  const m = css.match(new RegExp(`--${nome}: (\\d+) (\\d+) (\\d+);`));
  if (!m) throw new Error(`token --${nome} não encontrado`);
  return { r: Number(m[1]), g: Number(m[2]), b: Number(m[3]) };
}

describe("contraste WCAG", () => {
  it("preto sobre branco é 21:1 e a ordem não importa", () => {
    const [preto, branco] = [hexToRgb("#000000"), hexToRgb("#ffffff")];
    expect(contrastRatio(preto, branco)).toBeCloseTo(21, 1);
    expect(contrastRatio(branco, preto)).toBeCloseTo(21, 1);
  });

  it("hex inválido levanta erro em vez de devolver lixo", () => {
    expect(() => hexToRgb("nope")).toThrow(/inválida/);
  });
});

describe("paleta: todo texto se lê (mínimo 4,5:1)", () => {
  it.each([
    ["accent-700", "parchment"],
    ["accent-700", "paper"],
    ["accent-700", "accent-50"],
    ["accent-300", "forest-ink"],
    ["status-ok-dot", "parchment"],
    ["status-warn-dot", "parchment"],
    ["status-block-dot", "parchment"],
    ["status-ok-text", "status-ok-bg"],
    ["status-warn-text", "status-warn-bg"],
    ["status-block-text", "status-block-bg"],
    ["status-draft-text", "status-draft-bg"],
    ["saffron", "parchment"],
    ["lichen", "parchment"],
    ["mist", "parchment"],
  ])("%s sobre %s", (texto, fundo) => {
    expect(contrastRatio(token(texto), token(fundo))).toBeGreaterThanOrEqual(4.5);
  });

  it("o texto do item ativo se lê sobre o amarelo do menu", () => {
    expect(contrastRatio(hexToRgb("#16191b"), token("accent-300"))).toBeGreaterThanOrEqual(4.5);
  });
});

describe("cor de gráfico, PDF e e-mail é a mesma da tela", () => {
  it.each([
    ["okDot", "status-ok-dot"],
    ["okText", "status-ok-text"],
    ["warnDot", "status-warn-dot"],
    ["warnText", "status-warn-text"],
    ["blockDot", "status-block-dot"],
    ["obraAtiva", "status-ok-dot"],
    ["obraPausada", "status-warn-dot"],
    ["azulClaro", "accent-50"],
    ["forestInk", "forest-ink"],
    ["parchment", "parchment"],
  ] as const)("%s = --%s", (grafico, tela) => {
    expect(hexToRgb(CHART_COLORS[grafico])).toEqual(token(tela));
  });
});
