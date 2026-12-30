import { describe, expect, it } from "vitest";
import { avisoDeSituacao, COR_PADRAO, cssDoAcento, paletaDoAcento } from "../acento";
import { contrastRatio, hexToRgb } from "../contraste";

const CONCRETO = hexToRgb("#e9eceb");
const BRANCO = hexToRgb("#ffffff");
const ASFALTO = hexToRgb("#262b2f");
const TEXTO_MENU = hexToRgb("#16191b");

describe("cor do cliente", () => {
  it.each(["#064B63", "#22B8B5", "#F5BA00", "#FFFFFF", "#000000", "#FF0000", "#7A7A7A", "#C0FFEE", "#1F3A93"])(
    "%s: todo texto continua legível",
    (hex) => {
      const p = paletaDoAcento(hex)!;
      expect(contrastRatio(p[700], CONCRETO)).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(p[700], BRANCO)).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(p[700], p[50])).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(p[900], BRANCO)).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(p[300], ASFALTO)).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(p[300], TEXTO_MENU)).toBeGreaterThanOrEqual(4.5);
    },
  );

  it("usa a cor exata onde ela já se lê", () => {
    expect(paletaDoAcento("#064B63")![700]).toEqual(hexToRgb("#064B63"));
    expect(paletaDoAcento("#22B8B5")![300]).toEqual(hexToRgb("#22B8B5"));
  });

  it("cor padrão do Estrata e valor inválido não trocam nada", () => {
    for (const v of [COR_PADRAO, COR_PADRAO.toLowerCase(), "azul", "#fff", "</style><script>", null, undefined]) {
      expect(paletaDoAcento(v)).toBeNull();
      expect(cssDoAcento(v)).toBeNull();
    }
  });

  it("escreve só números nas variáveis de acento, nunca nas de situação", () => {
    const css = cssDoAcento("#064B63")!;
    expect(css).toMatch(/^:root:root\{(--[a-z0-9-]+:\d+ \d+ \d+;)+\}$/);
    expect(css).toContain("--accent-700:6 75 99;");
    expect(css).not.toContain("status");
  });
});

describe("aviso de cor parecida com a de situação", () => {
  it.each([
    ["#1c6b43", "aprovado"],
    ["#d35400", "em andamento"],
    ["#c0392b", "reprovado"],
  ])("%s parece %s", (hex, situacao) => expect(avisoDeSituacao(hex)).toContain(situacao));

  it.each(["#064B63", "#22B8B5", COR_PADRAO, "#7A7A7A", "azul"])("%s não avisa", (hex) => {
    expect(avisoDeSituacao(hex)).toBeNull();
  });
});
