/**
 * Suite de DOMÍNIO do _safe_eval (T-40.0).
 *
 * Testa que as fórmulas matemáticas reais (média, desvio, max/abs, ternário,
 * etc.) funcionam corretamente — feeding das variáveis, precedência de
 * operadores, null propagation em casos edge (var faltante, div zero).
 *
 * Complementar a `_safe_eval.security.test.ts` (que testa o que NÃO passa).
 */
import { describe, it, expect } from "vitest";
import { evaluate, tryEvaluate } from "./_safe_eval";

describe("_safe_eval — DOMÍNIO (8 casos de fórmulas reais)", () => {
  // 1. Média simples (caso típico FE17: pen = (r1+r2+r3)/3)
  it("média aritmética: (r1+r2+r3)/3 com r1=64,r2=66,r3=65 → 65", () => {
    const result = evaluate("(r1+r2+r3)/3", { r1: 64, r2: 66, r3: 65 });
    expect(result).toBe(65);
  });

  // 2. max + abs (FE17 checagem desvio: max(|r1-m|,|r2-m|,|r3-m|))
  it("max(abs(r1-m),abs(r2-m),abs(r3-m)) com r=64,66,65 m=65 → 1", () => {
    const result = evaluate("max(abs(r1-m),abs(r2-m),abs(r3-m))", {
      r1: 64,
      r2: 66,
      r3: 65,
      m: 65,
    });
    expect(result).toBe(1);
  });

  // 3. Ternário com string (ex.: classificação método "MUFLA" vs "FORNO")
  it("ternário string: metodo == 'MUFLA' ? 1 : 0 → 1", () => {
    const result = evaluate("metodo == 'MUFLA' ? 1 : 0", { metodo: "MUFLA" });
    expect(result).toBe(1);
  });

  // 4. Missing var → propaga null
  it("var faltante: r1 + r2 com r2=undefined → null", () => {
    const result = evaluate("r1 + r2", { r1: 10 });
    expect(result).toBeNull();
  });

  // 5. Divisão por zero → null (não Infinity nem crash)
  it("div zero: 10/0 → null (não Infinity)", () => {
    const result = evaluate("10/0", {});
    expect(result).toBeNull();
  });

  // 6. pow (ex.: cálculo de PI Pfeiffer & Van Doormaal)
  it("pow(10, 2) → 100", () => {
    const result = evaluate("pow(10, 2)", {});
    expect(result).toBe(100);
  });

  // 7. round (arredondamento)
  it("round(3.7) → 4", () => {
    const result = evaluate("round(3.7)", {});
    expect(result).toBe(4);
  });

  // 8. Precedência: 2 + 3 * 4 = 14 (não 20)
  it("precedência: 2 + 3 * 4 → 14", () => {
    const result = evaluate("2 + 3 * 4", {});
    expect(result).toBe(14);
  });
});

describe("_safe_eval — casos avançados (bônus para fórmulas reais)", () => {
  it("stddev_sample de 3 réplicas (FE17 desvio)", () => {
    // r=64,66,65 → mean=65, sum_sq=2, /(n-1)=1, sqrt=1
    const result = evaluate("stddev_sample(r1, r2, r3)", {
      r1: 64,
      r2: 66,
      r3: 65,
    });
    expect(result).toBe(1);
  });

  it("stddev_sample requer ≥2 valores (com 1 valor → null)", () => {
    const result = evaluate("stddev_sample(r1)", { r1: 10 });
    expect(result).toBeNull();
  });

  it("unary minus em variável: -r1 com r1=5 → -5", () => {
    const result = evaluate("-r1", { r1: 5 });
    expect(result).toBe(-5);
  });

  it("parentesis controla precedência: (2+3)*4 → 20", () => {
    const result = evaluate("(2+3)*4", {});
    expect(result).toBe(20);
  });

  it("comparador >= retorna 1/0 (não boolean)", () => {
    expect(evaluate("5 >= 5", {})).toBe(1);
    expect(evaluate("5 >= 6", {})).toBe(0);
  });

  it("&& curto-circuito: 1 && 0 → 0, 1 && 1 → 1", () => {
    expect(evaluate("1 && 0", {})).toBe(0);
    expect(evaluate("1 && 1", {})).toBe(1);
  });

  it("|| fallback: 0 || 5 → 1 (truthy)", () => {
    expect(evaluate("0 || 5", {})).toBe(1);
  });

  it("null em aritmética propaga: r1 + 5 com r1=null → null", () => {
    const result = evaluate("r1 + 5", { r1: null });
    expect(result).toBeNull();
  });

  it("string numérica em var converte: r1 + 5 com r1='10' → 15", () => {
    const result = evaluate("r1 + 5", { r1: "10" });
    expect(result).toBe(15);
  });

  it("empty string em var → null (propagação)", () => {
    const result = evaluate("r1 + 5", { r1: "" });
    expect(result).toBeNull();
  });
});

describe("_safe_eval — tryEvaluate", () => {
  it("retorna o valor em sucesso", () => {
    expect(tryEvaluate("1 + 2", {})).toBe(3);
  });

  it("retorna null em erro (em vez de lançar)", () => {
    expect(tryEvaluate("1 + ", {})).toBeNull();
    expect(tryEvaluate("require('fs')", {})).toBeNull();
    expect(tryEvaluate("funcao_inexistente()", {})).toBeNull();
  });
});

describe("_safe_eval — log10 (IST da DNIT 095/2006-EM Tab. 1 Obs. (1))", () => {
  it("log10(100) → 2 e log10(60) → 1,778151 (logaritmo decimal)", () => {
    expect(evaluate("log10(100)", {})).toBe(2);
    expect(evaluate("log10(x)", { x: 60 })).toBeCloseTo(1.778151, 6);
  });

  it("log10 de 0, negativo ou nulo → null (como sqrt de negativo)", () => {
    expect(evaluate("log10(0)", {})).toBeNull();
    expect(evaluate("log10(-1)", {})).toBeNull();
    expect(evaluate("log10(x)", { x: null })).toBeNull();
  });
});

describe("_safe_eval — interp (SPECS §Qualidade-Formulas-R3 §2.1, Ruling R3-7)", () => {
  it("interpola linearmente entre dois pontos: interp(2, 1,10, 3,30) → 20", () => {
    expect(evaluate("interp(2, 1, 10, 3, 30)", {})).toBe(20);
  });

  it("ordena os pares por x internamente (pares fora de ordem)", () => {
    expect(evaluate("interp(2, 3, 30, 1, 10)", {})).toBe(20);
  });

  it("x exatamente sobre um nó devolve o y do nó", () => {
    expect(evaluate("interp(3, 1, 10, 3, 30, 5, 20)", {})).toBe(30);
    expect(evaluate("interp(1, 1, 10, 3, 30, 5, 20)", {})).toBe(10);
  });

  it("interpola por partes numa curva de 5 pontos", () => {
    const expr = "interp(x, 1, 0, 2, 10, 3, 40, 4, 30, 5, 0)";
    expect(evaluate(expr, { x: 2.5 })).toBe(25);
    expect(evaluate(expr, { x: 3.5 })).toBe(35);
  });

  it("extrapola pela reta do segmento extremo (esquerda e direita)", () => {
    expect(evaluate("interp(0, 1, 10, 3, 30)", {})).toBe(0);
    expect(evaluate("interp(4, 1, 10, 3, 30)", {})).toBe(40);
    // usa o segmento extremo, não a reta global
    expect(evaluate("interp(6, 1, 0, 2, 10, 4, 10)", {})).toBe(10);
    expect(evaluate("interp(0, 1, 0, 2, 10, 4, 10)", {})).toBe(-10);
  });

  it("descarta par com null/string (par inválido não entra)", () => {
    expect(evaluate("interp(2, 1, 10, a, 5, 3, 30)", { a: null })).toBe(20);
    expect(evaluate("interp(2, 1, 10, 2, b, 3, 30)", { b: null })).toBe(20);
    expect(evaluate("interp(2, 1, 10, 'x', 5, 3, 30)", {})).toBe(20);
  });

  it("menos de 2 pares válidos → null", () => {
    expect(evaluate("interp(2, 1, 10)", {})).toBeNull();
    expect(evaluate("interp(2)", {})).toBeNull();
    expect(evaluate("interp(2, 1, 10, a, 5)", { a: null })).toBeNull();
  });

  it("x não numérico → null", () => {
    expect(evaluate("interp(x, 1, 10, 3, 30)", { x: null })).toBeNull();
    expect(evaluate("interp(x, 1, 10, 3, 30)", { x: "" })).toBeNull();
    expect(evaluate("interp(x, 1, 10, 3, 30)", {})).toBeNull();
  });

  it("y final ausente (nº ímpar de argumentos) → par incompleto descartado", () => {
    expect(evaluate("interp(2, 1, 10, 3, 30, 5)", {})).toBe(20);
    expect(evaluate("interp(2, 1, 10, 3)", {})).toBeNull();
  });

  it("x duplicado: vale o último par declarado", () => {
    expect(evaluate("interp(2, 1, 10, 3, 30, 3, 50)", {})).toBe(30);
  });
});
