import { describe, it, expect } from "vitest";
import { rotuloDaSaida, rotuloDaLinha } from "./_rotulos";
import type { FichaSpec } from "./_types";

const spec = {
  atributos: [{ name: "fck", label: "fck de projeto (MPa)" }],
  resultado_bruto: [
    { name: "campo_bruto", label: "Campo bruto" },
    { name: "tab", label: "Tabela", tableConfig: { rows: ["carga_kgf", "outra_linha"], rowLabels: { carga_kgf: "Carga de ruptura (kgf)" } } },
  ],
  formulas: [{ output: "saida_a", label: "Saída A (MPa)" }, { output: "saida_sem_rotulo" }],
} as unknown as FichaSpec;

describe("rotuloDaSaida", () => {
  it("campo do catálogo vence; depois o rótulo da fórmula; por fim o nome técnico sem underscore", () => {
    expect(rotuloDaSaida(spec, "fck")).toBe("fck de projeto (MPa)");
    expect(rotuloDaSaida(spec, "campo_bruto")).toBe("Campo bruto");
    expect(rotuloDaSaida(spec, "saida_a")).toBe("Saída A (MPa)");
    expect(rotuloDaSaida(spec, "saida_sem_rotulo")).toBe("saida sem rotulo");
    expect(rotuloDaSaida(spec, "desconhecida_x")).toBe("desconhecida x");
  });
});

describe("rotuloDaLinha", () => {
  it("usa rowLabels da tabela; sem rótulo cai no código sem underscore", () => {
    const tc = spec.resultado_bruto[1].tableConfig;
    expect(rotuloDaLinha(tc, "carga_kgf")).toBe("Carga de ruptura (kgf)");
    expect(rotuloDaLinha(tc, "outra_linha")).toBe("outra linha");
    expect(rotuloDaLinha(undefined, "x_y")).toBe("x y");
  });
});
