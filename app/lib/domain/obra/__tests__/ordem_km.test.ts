import { describe, it, expect } from "vitest";
import { compararPorKm, ordenarPorKm } from "../ordem_km";

const a = (nome: string, km_inicial: number | null, km_final: number | null = km_inicial) => ({ nome, km_inicial, km_final });

describe("ordem por km (T-282 N1)", () => {
  it("compara o km inicial como número, não como texto", () => {
    const r = ordenarPorKm([a("x", 100), a("y", 74.6), a("z", 9)]);
    expect(r.map((o) => o.km_inicial)).toEqual([9, 74.6, 100]);
  });
  it("empate no inicial: km final, depois nome", () => {
    const r = ordenarPorKm([a("b", 10, 20), a("a", 10, 30), a("c", 10, 20), a("d", 10, 15)]);
    expect(r.map((o) => o.nome)).toEqual(["d", "b", "c", "a"]);
  });
  it("sem km vai para o fim, por nome", () => {
    const r = ordenarPorKm([a("z", null), a("m", 5), a("b", null)]);
    expect(r.map((o) => o.nome)).toEqual(["m", "b", "z"]);
  });
  it("não altera o array de entrada", () => {
    const e = [a("x", 2), a("y", 1)];
    ordenarPorKm(e);
    expect(e.map((o) => o.nome)).toEqual(["x", "y"]);
  });
  it("compararPorKm devolve 0 para iguais", () => {
    expect(compararPorKm(a("x", 1, 2), a("x", 1, 2))).toBe(0);
  });
});
