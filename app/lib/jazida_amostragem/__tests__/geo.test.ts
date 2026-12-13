import { describe, it, expect } from "vitest";
import { calcularPontosSatelite } from "../geo";

/**
 * T-126 — malha de investigação Etapa 2: 1 poço
 * central + 4 satélites equidistantes em cruz cardinal (N/S/E/W), raio
 * default 30 m. Função pura — sem IO, sem DOM.
 */

describe("T-126 calcularPontosSatelite", () => {
  it("retorna 4 pontos (N, S, E, W) a partir do centro", () => {
    const satelites = calcularPontosSatelite(-19.9, -44.1, 30);
    expect(satelites).toHaveLength(4);
    expect(satelites.map((s) => s.papel).sort()).toEqual(["E", "N", "S", "W"]);
  });

  it("N fica ao norte (latitude maior) e S ao sul (latitude menor)", () => {
    const [norte] = calcularPontosSatelite(-19.9, -44.1, 30).filter((s) => s.papel === "N");
    const [sul] = calcularPontosSatelite(-19.9, -44.1, 30).filter((s) => s.papel === "S");
    expect(norte.latitude).toBeGreaterThan(-19.9);
    expect(sul.latitude).toBeLessThan(-19.9);
  });

  it("E fica a leste (longitude maior) e W a oeste (longitude menor)", () => {
    const [leste] = calcularPontosSatelite(-19.9, -44.1, 30).filter((s) => s.papel === "E");
    const [oeste] = calcularPontosSatelite(-19.9, -44.1, 30).filter((s) => s.papel === "W");
    expect(leste.longitude).toBeGreaterThan(-44.1);
    expect(oeste.longitude).toBeLessThan(-44.1);
  });

  it("distância do centro a cada satélite é aproximadamente o raio informado", () => {
    // Fórmula de Haversine simplificada pra validar (mesma ordem de grandeza,
    // tolerância de 1% — deslocamento angular pequeno, aproximação plana ok).
    const raioM = 30;
    const satelites = calcularPontosSatelite(-19.9, -44.1, raioM);
    for (const s of satelites) {
      const deltaLatM = Math.abs(s.latitude - -19.9) * 111320;
      const deltaLngM =
        Math.abs(s.longitude - -44.1) * 111320 * Math.cos((-19.9 * Math.PI) / 180);
      const distanciaM = Math.sqrt(deltaLatM ** 2 + deltaLngM ** 2);
      expect(distanciaM).toBeGreaterThan(raioM * 0.99);
      expect(distanciaM).toBeLessThan(raioM * 1.01);
    }
  });

  it("raio default é 30m quando omitido", () => {
    const comDefault = calcularPontosSatelite(-19.9, -44.1);
    const explicito30 = calcularPontosSatelite(-19.9, -44.1, 30);
    expect(comDefault).toEqual(explicito30);
  });
});
