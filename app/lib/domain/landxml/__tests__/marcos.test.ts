import { describe, it, expect } from "vitest";
import { marcosDoAlinhamento } from "../marcos";
import type { Alinhamento, ElementoArco, ElementoReta } from "../tipos";

const reta = (estacaInicial: number, comprimento: number, leste0 = 0, norte0 = 0): ElementoReta => ({
  tipo: "reta",
  inicio: { norte: norte0, leste: leste0 },
  fim: { norte: norte0, leste: leste0 + comprimento },
  comprimento,
  estacaInicial,
});

/** Arco de raio 100 com centro em (0, 0), começando no ponto mais a leste (θ = 0). */
const arco = (sentido: "cw" | "ccw", estacaInicial = 0, comprimento = (Math.PI / 2) * 100): ElementoArco => {
  const giro = (comprimento / 100) * (sentido === "ccw" ? 1 : -1);
  return {
    tipo: "arco",
    inicio: { norte: 0, leste: 100 },
    fim: { norte: 100 * Math.sin(giro), leste: 100 * Math.cos(giro) },
    centro: { norte: 0, leste: 0 },
    raio: 100,
    sentido,
    comprimento,
    estacaInicial,
  };
};

const alinhamento = (estacaInicial: number, elementos: Alinhamento["elementos"]): Alinhamento => ({
  nome: "BR-999",
  comprimento: elementos.reduce((s, e) => s + e.comprimento, 0),
  estacaInicial,
  elementos,
  perfisTerreno: [],
  greides: [],
  erro: null,
  avisos: [],
});

describe("marcosDoAlinhamento", () => {
  it("reta de 100 m com passo 20 dá 6 pontos, do início ao fim", () => {
    const r = marcosDoAlinhamento(alinhamento(0, [reta(0, 100)]), 20);
    expect(r.map((p) => p.km)).toEqual([0, 0.02, 0.04, 0.06, 0.08, 0.1]);
    expect(r.map((p) => p.x)).toEqual([0, 20, 40, 60, 80, 100]);
    expect(r.every((p) => p.y === 0)).toBe(true);
  });

  it("estaca inicial fora do passo: o primeiro ponto é o início e o seguinte é o próximo múltiplo", () => {
    const r = marcosDoAlinhamento(alinhamento(25610, [reta(25610, 100, 500000, 8800000)]), 20);
    expect(r.map((p) => p.km)).toEqual([25.61, 25.62, 25.64, 25.66, 25.68, 25.7, 25.71]);
    expect(r[0]).toEqual({ km: 25.61, x: 500000, y: 8800000 });
    expect(r[1].x).toBeCloseTo(500010, 9);
    expect(r[6].x).toBeCloseTo(500100, 9);
  });

  it("estaca final que não é múltiplo entra uma vez, no fim", () => {
    const r = marcosDoAlinhamento(alinhamento(0, [reta(0, 90)]), 20);
    expect(r.map((p) => p.km)).toEqual([0, 0.02, 0.04, 0.06, 0.08, 0.09]);
  });

  it("estaca final que é múltiplo não se repete", () => {
    const r = marcosDoAlinhamento(alinhamento(0, [reta(0, 40)]), 20);
    expect(r.map((p) => p.km)).toEqual([0, 0.02, 0.04]);
  });

  it("quarto de círculo horário: o ponto no meio do arco está no círculo, a 45 graus do início", () => {
    const comp = (Math.PI / 2) * 100;
    const r = marcosDoAlinhamento(alinhamento(0, [arco("cw")]), comp / 2);
    expect(r).toHaveLength(3);
    expect(r[1].x).toBeCloseTo(100 * Math.cos(Math.PI / 4), 3);
    expect(r[1].y).toBeCloseTo(-100 * Math.sin(Math.PI / 4), 3);
    expect(Math.hypot(r[1].x, r[1].y)).toBeCloseTo(100, 3);
    expect(r[2].x).toBeCloseTo(0, 3);
    expect(r[2].y).toBeCloseTo(-100, 3);
  });

  it("quarto de círculo anti-horário: o ponto no meio do arco está no círculo, a 45 graus do início", () => {
    const comp = (Math.PI / 2) * 100;
    const r = marcosDoAlinhamento(alinhamento(0, [arco("ccw")]), comp / 2);
    expect(r).toHaveLength(3);
    expect(r[1].x).toBeCloseTo(100 * Math.cos(Math.PI / 4), 3);
    expect(r[1].y).toBeCloseTo(100 * Math.sin(Math.PI / 4), 3);
    expect(r[2].x).toBeCloseTo(0, 3);
    expect(r[2].y).toBeCloseTo(100, 3);
  });

  it("arco com passo curto segue o círculo, não a corda", () => {
    const r = marcosDoAlinhamento(alinhamento(0, [arco("ccw")]), 20);
    for (const p of r) expect(Math.hypot(p.x, p.y)).toBeCloseTo(100, 3);
  });

  it("reta seguida de arco: as estacas seguem contínuas e a junção coincide", () => {
    const r = marcosDoAlinhamento(alinhamento(0, [reta(0, 100, 0, 0), arco("ccw", 100)]), 20);
    const kms = r.map((p) => p.km);
    expect(kms.slice(0, 7)).toEqual([0, 0.02, 0.04, 0.06, 0.08, 0.1, 0.12]);
    expect(new Set(kms).size).toBe(kms.length);
    expect([...kms].sort((a, b) => a - b)).toEqual(kms);
    // Em 100 m a reta termina em leste 100, norte 0, onde o arco começa.
    expect(r[5].x).toBeCloseTo(100, 6);
    expect(r[5].y).toBeCloseTo(0, 6);
    expect(kms[kms.length - 1]).toBe(0.257);
  });

  it("alinhamento com erro, sem elementos ou passo inválido: lista vazia", () => {
    expect(marcosDoAlinhamento({ ...alinhamento(0, [reta(0, 100)]), erro: "espiral" }, 20)).toEqual([]);
    expect(marcosDoAlinhamento(alinhamento(0, []), 20)).toEqual([]);
    expect(marcosDoAlinhamento(alinhamento(0, [reta(0, 100)]), 0)).toEqual([]);
  });
});
