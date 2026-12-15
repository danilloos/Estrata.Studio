import { describe, it, expect } from "vitest";
import {
  calcularCpk,
  limitesControle,
  detectarPontosFora,
  classificarCpk,
  MIN_AMOSTRAS_CEP,
  MIN_AMOSTRAS_LIMITES_FIRMES,
} from "../stats";

describe("cep/stats — MIN_AMOSTRAS_LIMITES_FIRMES", () => {
  it("abaixo de 20 resultados os limites de controle são provisórios (decisão do dono)", () => {
    expect(MIN_AMOSTRAS_LIMITES_FIRMES).toBe(20);
    expect(MIN_AMOSTRAS_LIMITES_FIRMES).toBeGreaterThan(MIN_AMOSTRAS_CEP);
  });
});

describe("cep/stats — MIN_AMOSTRAS_CEP", () => {
  it("o desvio amostral (n−1) exige ao menos 2 resultados", () => {
    expect(MIN_AMOSTRAS_CEP).toBe(2);
  });
});

describe("cep/stats — calcularCpk", () => {
  it("calcula Cpk bilateral simétrico (processo centrado)", () => {
    // μ=99, σ=0.5, faixa 97–101 (centro 99). Ambos lados = (2)/(1.5) = 1.333.
    const cpk = calcularCpk(99, 0.5, 101, 97);
    expect(cpk).not.toBeNull();
    expect(cpk!).toBeCloseTo(1.333, 2);
  });

  it("calcula Cpk com processo deslocado para cima (lado superior limita)", () => {
    // μ=100, σ=0.5 → sup=(101-100)/1.5=0.667, inf=(100-97)/1.5=2.0 → min=0.667.
    const cpk = calcularCpk(100, 0.5, 101, 97);
    expect(cpk).toBeCloseTo(0.667, 2);
  });

  it("calcula Cpk com processo deslocado para baixo (lado inferior limita)", () => {
    const cpk = calcularCpk(98, 0.5, 101, 97);
    expect(cpk).toBeCloseTo(0.667, 2);
  });

  it("calcula Cpk unilateral (só LSE)", () => {
    // μ=5.0, σ=0.1, LSE=5.3 (teor ±0.3) → (5.3-5.0)/0.3 = 1.0.
    const cpk = calcularCpk(5.0, 0.1, 5.3, null);
    expect(cpk).toBeCloseTo(1.0, 2);
  });

  it("calcula Cpk unilateral (só LIE)", () => {
    const cpk = calcularCpk(5.0, 0.1, null, 4.7);
    expect(cpk).toBeCloseTo(1.0, 2);
  });

  it("retorna null quando σ = 0 (sem variação)", () => {
    expect(calcularCpk(99, 0, 101, 97)).toBeNull();
  });

  it("retorna null quando σ negativo (inválido)", () => {
    expect(calcularCpk(99, -0.5, 101, 97)).toBeNull();
  });

  it("retorna null quando ambos os limites são null", () => {
    expect(calcularCpk(99, 0.5, null, null)).toBeNull();
  });

  it("retorna null quando media é NaN", () => {
    expect(calcularCpk(NaN, 0.5, 101, 97)).toBeNull();
  });

  it("retorna null quando media é Infinity", () => {
    expect(calcularCpk(Infinity, 0.5, 101, 97)).toBeNull();
  });

  it("processo altamente capaz (Cpk elevado)", () => {
    // μ=99, σ=0.1, 97–101 → ambos lados = 2/0.3 = 6.67.
    const cpk = calcularCpk(99, 0.1, 101, 97);
    expect(cpk).toBeCloseTo(6.67, 1);
  });
});

describe("cep/stats — limitesControle", () => {
  it("calcula UCL/LCL em ±3σ da média", () => {
    const lc = limitesControle(100, 2);
    expect(lc.media).toBe(100);
    expect(lc.sigma).toBe(2);
    expect(lc.ucl).toBe(106);
    expect(lc.lcl).toBe(94);
  });

  it("σ = 0 produz UCL = LCL = média (sem variação)", () => {
    const lc = limitesControle(50, 0);
    expect(lc.sigma).toBe(0);
    expect(lc.ucl).toBe(50);
    expect(lc.lcl).toBe(50);
  });

  it("σ negativo é tratado como 0 (defensivo)", () => {
    const lc = limitesControle(50, -1);
    expect(lc.sigma).toBe(0);
    expect(lc.ucl).toBe(50);
    expect(lc.lcl).toBe(50);
  });

  it("lança quando media não é finito", () => {
    expect(() => limitesControle(NaN, 1)).toThrow(/não-finita/);
    expect(() => limitesControle(Infinity, 1)).toThrow(/não-finita/);
  });
});

describe("cep/stats — detectarPontosFora (WE Rule 1)", () => {
  it("marca pontos dentro dos limites como não-NC", () => {
    const pontos = detectarPontosFora([98, 100, 102], 106, 94);
    expect(pontos.every((p) => !p.foraControle)).toBe(true);
    expect(pontos).toHaveLength(3);
    expect(pontos[0].indice).toBe(0);
  });

  it("marca ponto acima de UCL como NC", () => {
    const pontos = detectarPontosFora([100, 107], 106, 94);
    expect(pontos[0].foraControle).toBe(false);
    expect(pontos[1].foraControle).toBe(true);
  });

  it("marca ponto abaixo de LCL como NC", () => {
    const pontos = detectarPontosFora([93, 100], 106, 94);
    expect(pontos[0].foraControle).toBe(true);
    expect(pontos[1].foraControle).toBe(false);
  });

  it("ponto exatamente no limite NÃO é NC (condição estrita >/<)", () => {
    const pontos = detectarPontosFora([106, 94], 106, 94);
    expect(pontos[0].foraControle).toBe(false); // 106 não é > 106
    expect(pontos[1].foraControle).toBe(false); // 94 não é < 94
  });

  it("array vazio retorna vazio", () => {
    expect(detectarPontosFora([], 106, 94)).toEqual([]);
  });

  it("preserva índices sequenciais", () => {
    const pontos = detectarPontosFora([1, 2, 3, 4], 10, 0);
    expect(pontos.map((p) => p.indice)).toEqual([0, 1, 2, 3]);
    expect(pontos.map((p) => p.valor)).toEqual([1, 2, 3, 4]);
  });
});

describe("cep/stats — classificarCpk", () => {
  it("Cpk ≥ 1.33 → capaz (verde)", () => {
    expect(classificarCpk(1.33)).toBe("capaz");
    expect(classificarCpk(1.5)).toBe("capaz");
    expect(classificarCpk(2.0)).toBe("capaz");
  });

  it("Cpk 1.0–1.32 → marginal (amarelo)", () => {
    expect(classificarCpk(1.0)).toBe("marginal");
    expect(classificarCpk(1.1)).toBe("marginal");
    expect(classificarCpk(1.329)).toBe("marginal");
  });

  it("Cpk < 1.0 → incapaz (vermelho)", () => {
    expect(classificarCpk(0.99)).toBe("incapaz");
    expect(classificarCpk(0.5)).toBe("incapaz");
    expect(classificarCpk(0)).toBe("incapaz");
    expect(classificarCpk(-1)).toBe("incapaz");
  });

  it("Cpk null → incapaz (fallback conservador)", () => {
    expect(classificarCpk(null)).toBe("incapaz");
  });

  it("limiar exato 1.33 é capaz", () => {
    expect(classificarCpk(1.33)).toBe("capaz");
  });

  it("limiar exato 1.0 é marginal", () => {
    expect(classificarCpk(1.0)).toBe("marginal");
  });
});
