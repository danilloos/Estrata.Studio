import { describe, expect, it } from "vitest";
import { lerPontos } from "../coresDaLogo";

type Ponto = [number, number, number, number];
const VAZIO: Ponto = [0, 0, 0, 0];
const pontos = (...partes: [Ponto, number][]) =>
  new Uint8ClampedArray(partes.flatMap(([p, n]) => Array.from({ length: n }, () => p).flat()));

describe("leitura da logo do cliente", () => {
  it("devolve as cores da marca, da mais usada para a menos usada, no tom exato", () => {
    const r = lerPontos(pontos([VAZIO, 500], [[255, 196, 0, 255], 60], [[6, 75, 99, 255], 300]));
    expect(r).toEqual({ transparente: true, clara: false, cores: ["#064B63", "#FFC400"] });
  });

  it("junta tons vizinhos e ignora borda meio transparente", () => {
    const r = lerPontos(pontos([VAZIO, 100], [[6, 75, 99, 255], 200], [[12, 82, 104, 255], 150], [[200, 0, 0, 90], 300]));
    expect(r.cores).toEqual(["#064B63"]);
  });

  it("preto, branco e cinza não são cor de marca", () => {
    expect(lerPontos(pontos([VAZIO, 50], [[0, 0, 0, 255], 90], [[120, 122, 125, 255], 40], [[255, 255, 255, 255], 40])).cores).toEqual([]);
  });

  it("letra quase preta com fundo de cor não vence a cor da marca", () => {
    expect(lerPontos(pontos([VAZIO, 50], [[0, 31, 31, 255], 300], [[34, 184, 181, 255], 60])).cores).toEqual(["#22B8B5"]);
  });

  it("reconhece imagem sem fundo transparente", () => {
    expect(lerPontos(pontos([[255, 255, 255, 255], 500], [[6, 75, 99, 255], 100])).transparente).toBe(false);
  });

  it("logo branca é clara; logo escura não é", () => {
    expect(lerPontos(pontos([VAZIO, 100], [[255, 255, 255, 255], 100])).clara).toBe(true);
    expect(lerPontos(pontos([VAZIO, 100], [[6, 75, 99, 255], 100])).clara).toBe(false);
    expect(lerPontos(pontos([VAZIO, 100])).clara).toBe(false);
  });
});
