import { createHash } from "node:crypto";
import { describe, it, expect } from "vitest";
import { agruparEmBlocos, montarBloco, type Ponto } from "../bloco";
import { AcumuladorDePontos, FAIXA_UTM, foraDaFaixaUtm, foraDoBloco, montarBlocosDoArquivo } from "../validacao";

const N0 = 8_000_000;
const E0 = 300_000;
const sha = (d: Uint8Array) => createHash("sha256").update(d).digest("hex");

describe("validação de pontos", () => {
  it("faixa UTM: dentro, fora do leste, fora do norte do hemisfério", () => {
    expect(foraDaFaixaUtm(N0 * 10000, E0 * 10000, "S")).toBe(false);
    expect(foraDaFaixaUtm(N0 * 10000, 50_000 * 10000, "S")).toBe(true);
    expect(foraDaFaixaUtm(5_000_000 * 10000, E0 * 10000, "S")).toBe(true);
    expect(foraDaFaixaUtm(N0 * 10000, E0 * 10000, "N")).toBe(true);
    expect(FAIXA_UTM.leste).toEqual({ min: 100_000, max: 900_000 });
  });

  it("fora do bloco: negativo ou cota fora de int32", () => {
    expect(foraDoBloco(-1, 0, 0, 0, 0)).toBe(true);
    expect(foraDoBloco(10, 10, 2147483648, 0, 0)).toBe(true);
    expect(foraDoBloco(10, 10, 5, 0, 0)).toBe(false);
  });

  it("acumulador guarda os válidos, conta os inválidos e cresce além do vetor inicial", () => {
    const a = new AcumuladorDePontos("S");
    const lote: number[] = [];
    for (let i = 0; i < 5000; i++) lote.push(N0 + i, E0 + i, 100 + i);
    lote.push(1, 1, 1); // fora da faixa
    a.adicionar(new Float64Array(lote));
    expect(a.n).toBe(5000);
    expect(a.invalidosFaixa).toBe(1);
    expect([...a.xyz.subarray(3 * 4999, 3 * 5000)]).toEqual([N0 + 4999, E0 + 4999, 100 + 4999]);
  });
});

describe("montagem dos blocos do arquivo", () => {
  it("mesmos blocos do codec, na ordem (bn, be, parte), com o resumo injetado", () => {
    const pontos: Ponto[] = [];
    for (let b = 0; b < 3; b++) for (let k = 0; k < 4; k++) pontos.push({ norte: N0 + 250 - b * 100 + k, leste: E0 + 150 * b + k, cota: 100 + k });
    const xyz = new Float64Array(pontos.flatMap((p) => [p.norte, p.leste, p.cota]));
    const r = montarBlocosDoArquivo(xyz, pontos.length, sha);
    const esperado = agruparEmBlocos(pontos).map((b) => ({ bn: b.bn, be: b.be, parte: b.parte, dados: montarBloco(b.pontos) }));
    expect(r.map((b) => [b.bn, b.be, b.parte])).toEqual(esperado.map((b) => [b.bn, b.be, b.parte]));
    expect(r.map((b) => [...b.dados])).toEqual(esperado.map((b) => [...b.dados]));
    expect(r.every((b) => b.sha256 === sha(b.dados))).toBe(true);
  });
});
