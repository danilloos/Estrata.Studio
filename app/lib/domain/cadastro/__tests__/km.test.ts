import { describe, it, expect } from "vitest";
import { kmConcDeKmSnv, kmSnvDeKmConc, type MarcoSnv } from "../km";

/** Marcos a cada 100 m da concessão; o km SNV anda no mesmo passo, deslocado de 0,500. */
const trecho = (t: string, kmConc: number[], snvIni: number, passo = 0.1): MarcoSnv[] =>
  kmConc.map((k, i) => ({ kmConc: k, kmSnv: Math.round((snvIni + i * passo) * 1000) / 1000, trechoSnv: t }));

const BASE: MarcoSnv[] = trecho("116BBA0010", [10.0, 10.1, 10.2, 10.3], 10.5);

describe("kmSnvDeKmConc", () => {
  it("interpola entre dois marcos vizinhos do mesmo trecho SNV", () => {
    expect(kmSnvDeKmConc(BASE, 10.15)).toEqual({ trechoSnv: "116BBA0010", kmSnv: 10.65 });
  });

  it("no próprio marco devolve o km SNV do marco", () => {
    expect(kmSnvDeKmConc(BASE, 10.2)).toEqual({ trechoSnv: "116BBA0010", kmSnv: 10.7 });
  });

  it("não depende da ordem em que os marcos chegam", () => {
    expect(kmSnvDeKmConc([...BASE].reverse(), 10.15)).toEqual({ trechoSnv: "116BBA0010", kmSnv: 10.65 });
  });

  it("fora do alcance dos marcos não devolve valor", () => {
    expect(kmSnvDeKmConc(BASE, 9.99)).toBeNull();
    expect(kmSnvDeKmConc(BASE, 10.31)).toBeNull();
    expect(kmSnvDeKmConc([], 10)).toBeNull();
  });

  it("entre dois trechos SNV diferentes não interpola; nos marcos de cada lado devolve o de cada um", () => {
    const dois = [...trecho("A", [1.0, 1.1], 5.0), ...trecho("B", [1.2, 1.3], 0.0)];
    expect(kmSnvDeKmConc(dois, 1.15)).toBeNull();
    expect(kmSnvDeKmConc(dois, 1.1)).toEqual({ trechoSnv: "A", kmSnv: 5.1 });
    expect(kmSnvDeKmConc(dois, 1.2)).toEqual({ trechoSnv: "B", kmSnv: 0 });
  });

  it("trecho SNV que recomeça: o km SNV repete em outro trecho e o km da concessão decide", () => {
    const dois = [...trecho("A", [1.0, 1.1], 0.0), ...trecho("B", [1.2, 1.3], 0.0)];
    expect(kmSnvDeKmConc(dois, 1.05)).toEqual({ trechoSnv: "A", kmSnv: 0.05 });
    expect(kmSnvDeKmConc(dois, 1.25)).toEqual({ trechoSnv: "B", kmSnv: 0.05 });
  });

  it("sentido do SNV oposto ao da concessão: o km SNV diminui", () => {
    const inverso = trecho("324BBA0340", [519.2, 519.3, 519.4], 513.8, -0.1);
    expect(kmSnvDeKmConc(inverso, 519.25)).toEqual({ trechoSnv: "324BBA0340", kmSnv: 513.75 });
  });

  it("marco sem km SNV ou sem trecho SNV corta a interpolação dos dois lados", () => {
    const furo: MarcoSnv[] = [
      { kmConc: 1.0, kmSnv: 1.0, trechoSnv: "A" },
      { kmConc: 1.1, kmSnv: null, trechoSnv: "A" },
      { kmConc: 1.2, kmSnv: 1.2, trechoSnv: "A" },
      { kmConc: 1.3, kmSnv: 1.3, trechoSnv: null },
    ];
    expect(kmSnvDeKmConc(furo, 1.05)).toBeNull();
    expect(kmSnvDeKmConc(furo, 1.15)).toBeNull();
    expect(kmSnvDeKmConc(furo, 1.25)).toBeNull();
    expect(kmSnvDeKmConc(furo, 1.0)).toEqual({ trechoSnv: "A", kmSnv: 1.0 });
  });

  it("ponta de trecho com comprimento livre: o passo do SNV pode ser menor que o do terreno, sem corte", () => {
    const ponta: MarcoSnv[] = [
      { kmConc: 423.2, kmSnv: 423.754, trechoSnv: "116BBA0690" },
      { kmConc: 423.3, kmSnv: 423.821, trechoSnv: "116BBA0690" },
    ];
    expect(kmSnvDeKmConc(ponta, 423.24)).toEqual({ trechoSnv: "116BBA0690", kmSnv: 423.781 });
  });

  it("km SNV repetido no fim do trecho: passo zero entre dois marcos", () => {
    const fim: MarcoSnv[] = [
      { kmConc: 91.5, kmSnv: 91.463, trechoSnv: "116BPE0470" },
      { kmConc: 91.6, kmSnv: 91.494, trechoSnv: "116BPE0470" },
      { kmConc: 91.7, kmSnv: 91.494, trechoSnv: "116BPE0470" },
    ];
    expect(kmSnvDeKmConc(fim, 91.65)).toEqual({ trechoSnv: "116BPE0470", kmSnv: 91.494 });
  });
});

describe("kmConcDeKmSnv", () => {
  it("interpola entre dois marcos vizinhos do trecho", () => {
    expect(kmConcDeKmSnv(BASE, "116BBA0010", 10.65)).toBe(10.15);
  });

  it("no próprio marco devolve o km da concessão do marco", () => {
    expect(kmConcDeKmSnv(BASE, "116BBA0010", 10.7)).toBe(10.2);
  });

  it("fora do alcance do trecho, ou de trecho que não existe, não devolve valor", () => {
    expect(kmConcDeKmSnv(BASE, "116BBA0010", 10.4)).toBeNull();
    expect(kmConcDeKmSnv(BASE, "116BBA0010", 10.9)).toBeNull();
    expect(kmConcDeKmSnv(BASE, "outro", 10.6)).toBeNull();
  });

  it("trecho SNV que recomeça: o trecho informado escolhe o lado", () => {
    const dois = [...trecho("A", [1.0, 1.1], 0.0), ...trecho("B", [1.2, 1.3], 0.0)];
    expect(kmConcDeKmSnv(dois, "A", 0.05)).toBe(1.05);
    expect(kmConcDeKmSnv(dois, "B", 0.05)).toBe(1.25);
  });

  it("sentido do SNV oposto ao da concessão", () => {
    const inverso = trecho("324BBA0340", [519.2, 519.3, 519.4], 513.8, -0.1);
    expect(kmConcDeKmSnv(inverso, "324BBA0340", 513.75)).toBe(519.25);
  });

  it("km SNV repetido: devolve o primeiro marco na ordem da concessão e não divide por zero", () => {
    const fim: MarcoSnv[] = [
      { kmConc: 91.5, kmSnv: 91.463, trechoSnv: "116BPE0470" },
      { kmConc: 91.6, kmSnv: 91.494, trechoSnv: "116BPE0470" },
      { kmConc: 91.7, kmSnv: 91.494, trechoSnv: "116BPE0470" },
    ];
    expect(kmConcDeKmSnv(fim, "116BPE0470", 91.494)).toBe(91.6);
    expect(kmConcDeKmSnv(fim, "116BPE0470", 91.4785)).toBe(91.55);
  });

  it("ponta de trecho com comprimento livre: interpola pelo passo do SNV, sem corte", () => {
    const ponta: MarcoSnv[] = [
      { kmConc: 423.2, kmSnv: 423.754, trechoSnv: "116BBA0690" },
      { kmConc: 423.3, kmSnv: 423.821, trechoSnv: "116BBA0690" },
    ];
    expect(kmConcDeKmSnv(ponta, "116BBA0690", 423.781)).toBe(423.24);
  });

  it("ida e volta: convertendo os dois lados volta ao km de partida (milímetro)", () => {
    for (const k of [10.0, 10.033, 10.15, 10.2999, 10.3]) {
      const s = kmSnvDeKmConc(BASE, k)!;
      expect(kmConcDeKmSnv(BASE, s.trechoSnv, s.kmSnv)).toBeCloseTo(k, 3);
    }
  });
});
