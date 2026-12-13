import { describe, it, expect } from "vitest";
import { exprPorZoom } from "../escala";

describe("T-216 escala dos marcadores por zoom", () => {
  it("gera a expressão interpolate do maplibre com as mesmas constantes", () => {
    expect(exprPorZoom(1)).toEqual(["interpolate", ["linear"], ["zoom"], 6, 1, 14, 0.6]);
    expect(exprPorZoom(20)).toEqual(["interpolate", ["linear"], ["zoom"], 6, 20, 14, 12]);
  });
});
