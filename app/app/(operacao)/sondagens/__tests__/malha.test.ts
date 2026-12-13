import { describe, it, expect } from "vitest";
import { linhasDaMalha } from "../malha";

const m = (rodovia: string, km: number, lon: number, lat: number) => ({ rodovia, km, lon, lat });

describe("linhasDaMalha", () => {
  it("uma linha por rodovia, na ordem do km", () => {
    const fc = linhasDaMalha([m("BR-116/BA", 1, -41, -12), m("BR-116/BA", 0, -41.01, -12), m("BR-324/BA", 5, -40, -13), m("BR-324/BA", 6, -40.01, -13)]);
    expect(fc.features).toHaveLength(2);
    expect(fc.features[0].properties).toEqual({ rodovia: "BR-116/BA" });
    expect(fc.features[0].geometry.coordinates).toEqual([[-41.01, -12], [-41, -12]]);
  });

  it("lacuna de km na malha quebra a linha (não risca reta sobre o vazio)", () => {
    const fc = linhasDaMalha([m("BR-116/BA", 0, 0, 0), m("BR-116/BA", 1, 0, 1), m("BR-116/BA", 30, 0, 30), m("BR-116/BA", 31, 0, 31)]);
    expect(fc.features).toHaveLength(2);
  });

  it("concessão sem malha ou marco isolado: coleção vazia", () => {
    expect(linhasDaMalha([]).features).toEqual([]);
    expect(linhasDaMalha([m("BR-116/BA", 0, 0, 0)]).features).toEqual([]);
  });
});
