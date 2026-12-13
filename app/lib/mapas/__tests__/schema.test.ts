import { describe, it, expect } from "vitest";
import { comGeo } from "../schema";

describe("comGeo", () => {
  it("mantém itens com latitude/longitude numéricas", () => {
    const rows = [{ id: "a", latitude: -23.5, longitude: -46.6 }];
    expect(comGeo(rows)).toEqual(rows);
  });

  it("filtra latitude/longitude null", () => {
    const rows = [{ id: "a", latitude: null, longitude: null }];
    expect(comGeo(rows)).toEqual([]);
  });

  it("filtra quando só um dos dois é null", () => {
    const rows = [{ id: "a", latitude: -23.5, longitude: null }];
    expect(comGeo(rows)).toEqual([]);
  });

  it("filtra NaN/Infinity", () => {
    const rows = [
      { id: "a", latitude: NaN, longitude: -46.6 },
      { id: "b", latitude: -23.5, longitude: Infinity },
    ];
    expect(comGeo(rows)).toEqual([]);
  });

  it("lista vazia retorna lista vazia", () => {
    expect(comGeo([])).toEqual([]);
  });
});
