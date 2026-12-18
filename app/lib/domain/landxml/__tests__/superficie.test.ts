import { describe, it, expect } from "vitest";
import { construirIndice, cotaNoPonto } from "../superficie";

// Plano inclinado: cota = 100 + 0,1 * N + 0,2 * E, num quadrado de 100 m (N 0..100, E 0..100) em dois triângulos.
// Triângulo = 9 números (n1 e1 z1 n2 e2 z2 n3 e3 z3). Dados fictícios.
const z = (n: number, e: number) => 100 + 0.1 * n + 0.2 * e;
const tri = (a: [number, number], b: [number, number], c: [number, number]) => [
  a[0], a[1], z(...a),
  b[0], b[1], z(...b),
  c[0], c[1], z(...c),
];
const DOIS = [...tri([0, 0], [100, 0], [100, 100]), ...tri([0, 0], [100, 100], [0, 100])];

describe("cotaNoPonto", () => {
  const idx = construirIndice(DOIS, 40);

  it("interpola no plano do triângulo que contém o ponto", () => {
    expect(cotaNoPonto(idx, 70, 20)).toBeCloseTo(z(70, 20), 9);
    expect(cotaNoPonto(idx, 10, 90)).toBeCloseTo(z(10, 90), 9);
    expect(cotaNoPonto(idx, 50.5, 33.3)).toBeCloseTo(z(50.5, 33.3), 9);
  });

  it("ponto na aresta (inclusive a diagonal comum) e no vértice tem cota", () => {
    expect(cotaNoPonto(idx, 50, 50)).toBeCloseTo(z(50, 50), 9); // diagonal
    expect(cotaNoPonto(idx, 100, 40)).toBeCloseTo(z(100, 40), 9); // borda
    expect(cotaNoPonto(idx, 0, 0)).toBeCloseTo(z(0, 0), 9); // vértice
    expect(cotaNoPonto(idx, 100, 100)).toBeCloseTo(z(100, 100), 9);
  });

  it("ponto fora da superfície devolve null", () => {
    expect(cotaNoPonto(idx, -0.01, 50)).toBeNull();
    expect(cotaNoPonto(idx, 50, 100.5)).toBeNull();
    expect(cotaNoPonto(idx, 5000, 5000)).toBeNull();
  });

  it("ignora triângulo degenerado (vértices alinhados ou repetidos) e conta", () => {
    const ruim = [0, 0, 1, 50, 50, 2, 100, 100, 3, 10, 10, 5, 10, 10, 5, 20, 20, 6];
    const i = construirIndice([...ruim, ...DOIS], 40);
    expect(i.degenerados).toBe(2);
    expect(i.quantidade).toBe(2);
    expect(cotaNoPonto(i, 30, 10)).toBeCloseTo(z(30, 10), 9);
  });

  it("só com triângulos degenerados, tudo é null", () => {
    const i = construirIndice([0, 0, 1, 50, 50, 2, 100, 100, 3], 40);
    expect(i.quantidade).toBe(0);
    expect(cotaNoPonto(i, 50, 50)).toBeNull();
  });

  it("ignora triângulo com cota não numérica", () => {
    const i = construirIndice([0, 0, NaN, 100, 0, 1, 0, 100, 1], 40);
    expect(i.quantidade).toBe(0);
    expect(i.degenerados).toBe(1);
  });

  it("triângulo maior que a célula da grade continua achado em qualquer parte", () => {
    const i = construirIndice(DOIS, 5);
    expect(cotaNoPonto(i, 95, 97)).toBeCloseTo(z(95, 97), 9);
    expect(cotaNoPonto(i, 3, 2)).toBeCloseTo(z(3, 2), 9);
  });

  it("coordenadas grandes (UTM) mantêm a precisão", () => {
    const zu = (n: number, e: number) => 250 + 0.05 * (n - 8_000_000) + 0.02 * (e - 500_000);
    const t = (a: [number, number], b: [number, number], c: [number, number]) =>
      [a, b, c].flatMap(([n, e]) => [n, e, zu(n, e)]);
    const i = construirIndice(
      [...t([8_000_000, 500_000], [8_000_100, 500_000], [8_000_000, 500_100])],
      50,
    );
    expect(cotaNoPonto(i, 8_000_020, 500_030)).toBeCloseTo(zu(8_000_020, 500_030), 6);
  });
});
