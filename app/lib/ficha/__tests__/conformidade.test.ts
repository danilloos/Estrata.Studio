import { describe, it, expect } from "vitest";
import { conformidadeDoCalculo } from "../conformidade";

/** T-234: conformidade da ficha a partir das saídas binárias (_status, _atendido, _conforme) do cálculo. */
describe("conformidadeDoCalculo", () => {
  it("todas as saídas de status em 1 → conforme", () => {
    expect(conformidadeDoCalculo({ pen_status: 1, pa_status: 1, fck_atendido: 1 })).toBe("conforme");
  });

  it("qualquer saída de status em 0 → não conforme (mesmo com outras em 1)", () => {
    expect(conformidadeDoCalculo({ pen_status: 1, pa_status: 0 })).toBe("nao_conforme");
    expect(conformidadeDoCalculo({ abatimento_conforme: 0, fctm_atendido: 1 })).toBe("nao_conforme");
  });

  it("sem saída binária de status, nula ou ausente → sem status", () => {
    expect(conformidadeDoCalculo({ media: 5 })).toBe("sem_status");
    expect(conformidadeDoCalculo({ pen_status: null })).toBe("sem_status");
    expect(conformidadeDoCalculo(null)).toBe("sem_status");
    expect(conformidadeDoCalculo(undefined)).toBe("sem_status");
    expect(conformidadeDoCalculo({})).toBe("sem_status");
  });

  it("ignora saídas de texto e valores que não são 0/1 (ex.: classificação, contagem)", () => {
    expect(conformidadeDoCalculo({ tl_teor_classificacao: "ok", pen_status: 1 })).toBe("conforme");
    expect(conformidadeDoCalculo({ x_status: 2, y_status: "texto" })).toBe("sem_status");
    expect(conformidadeDoCalculo({ fe14_avaliados: 0 })).toBe("sem_status");
  });
});
