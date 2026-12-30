import { describe, it, expect } from "vitest";
import { divergenciaExtensao, LIMITE_DIVERGENCIA_M, LIMITE_DIVERGENCIA_PCT } from "../obras_divergencia";

describe("divergenciaExtensao: inventário contra o comprimento entre os km", () => {
  it("os limites são 10 m e 10 %", () => {
    expect(LIMITE_DIVERGENCIA_M).toBe(10);
    expect(LIMITE_DIVERGENCIA_PCT).toBe(10);
  });

  it("coincide: sem divergência e comprimento em metros", () => {
    const r = divergenciaExtensao({ extensaoM: 120, kmInicial: 10, kmFinal: 10.12 });
    expect(r).toEqual({ comprimentoM: 120, diferencaM: 0, limiteM: 12, diverge: false });
  });

  it("obra curta: vale o piso de 10 m (diferença de 9 m não avisa, de 11 m avisa)", () => {
    expect(divergenciaExtensao({ extensaoM: 30, kmInicial: 1, kmFinal: 1.039 })?.diverge).toBe(false);
    const r = divergenciaExtensao({ extensaoM: 30, kmInicial: 1, kmFinal: 1.041 });
    expect(r?.limiteM).toBe(10);
    expect(r?.diverge).toBe(true);
  });

  it("obra longa: vale 10 % do inventário (diferença de 15 m em 200 m não avisa; de 25 m avisa)", () => {
    const sem = divergenciaExtensao({ extensaoM: 200, kmInicial: 5, kmFinal: 5.215 });
    expect(sem).toMatchObject({ limiteM: 20, diferencaM: 15, diverge: false });
    expect(divergenciaExtensao({ extensaoM: 200, kmInicial: 5, kmFinal: 5.225 })?.diverge).toBe(true);
  });

  it("exatamente no limite não avisa (a regra é maior que)", () => {
    expect(divergenciaExtensao({ extensaoM: 200, kmInicial: 5, kmFinal: 5.22 })?.diverge).toBe(false);
    expect(divergenciaExtensao({ extensaoM: 50, kmInicial: 5, kmFinal: 5.04 })?.diverge).toBe(false);
  });

  it("a diferença vale nos dois sentidos (inventário maior ou menor que o trecho)", () => {
    expect(divergenciaExtensao({ extensaoM: 200, kmInicial: 5, kmFinal: 5.15 })?.diverge).toBe(true);
    expect(divergenciaExtensao({ extensaoM: 200, kmInicial: 5, kmFinal: 5.25 })?.diverge).toBe(true);
  });

  it("não acumula erro de ponto flutuante: 0,1 km a menos de 100 m exatos", () => {
    const r = divergenciaExtensao({ extensaoM: 100, kmInicial: 0.1, kmFinal: 0.2 });
    expect(r?.comprimentoM).toBe(100);
    expect(r?.diferencaM).toBe(0);
  });

  it("sem extensão no inventário (passarela): não há o que comparar", () => {
    expect(divergenciaExtensao({ extensaoM: null, kmInicial: 1, kmFinal: 2 })).toBeNull();
    expect(divergenciaExtensao({ extensaoM: undefined, kmInicial: 1, kmFinal: 2 })).toBeNull();
  });
});
