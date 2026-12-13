import { describe, it, expect } from "vitest";
import { kmDentroDoTrecho, rodoviasDosTrechos } from "./destino";

const T = [
  { rodovia: "BR-116", kmInicial: 400, kmFinal: 420 },
  { rodovia: "br-116", kmInicial: 430, kmFinal: 430 },
  { rodovia: "BA-099", kmInicial: 10, kmFinal: 12 },
];

describe("destino da carga (espelha a conferência de registrar_saida)", () => {
  it("rodovias distintas, sem caixa repetida", () => {
    expect(rodoviasDosTrechos(T)).toEqual(["BA-099", "BR-116"]);
  });
  it("km dentro de algum trecho da rodovia (limites inclusos; trecho pontual)", () => {
    expect(kmDentroDoTrecho(T, "BR-116", 400)).toBe(true);
    expect(kmDentroDoTrecho(T, "br-116", 430)).toBe(true);
    expect(kmDentroDoTrecho(T, "BR-116", 425)).toBe(false);
    expect(kmDentroDoTrecho(T, "BA-099", 400)).toBe(false);
  });
  it("obra sem trecho: sempre fora (aviso)", () => {
    expect(kmDentroDoTrecho([], "BR-116", 1)).toBe(false);
  });
});
