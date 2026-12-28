import { describe, expect, it } from "vitest";
import { FE07_COMPRESSAO_AXIAL } from "@/lib/domain/ficha_catalogo/FE07_compressao_axial";
import { calcular } from "@/lib/domain/ficha_catalogo/_helpers";
import { classeCimento, coeficienteS, fracaoNaIdade, resistenciaEsperada } from "../curva_resistencia";

describe("curva de resistência do concreto no tempo", () => {
  it("o coeficiente muda com o fck: 35 ainda é a primeira faixa e 60 já é a última", () => {
    expect([20, 35, 35.1, 59.9, 60, 90].map((fck) => coeficienteS(fck, "normal"))).toEqual([0.5, 0.5, 0.4, 0.4, 0.3, 0.3]);
  });

  it("cimento lento espera menos no começo; cimento rápido, mais", () => {
    expect(resistenciaEsperada(30, 7, "lento")).toBe(16.5);
    expect(resistenciaEsperada(30, 7, "normal")).toBe(18.2);
    expect(resistenciaEsperada(30, 7, "rapido")).toBe(22.2);
  });

  it("aos 3, 7, 14 e 28 dias as frações batem com a conta feita à mão", () => {
    const fracoes = [3, 7, 14, 28].map((t) => Number(fracaoNaIdade(t, 0.5)!.toFixed(3)));
    expect(fracoes).toEqual([0.358, 0.607, 0.813, 1]);
  });

  it("depois de 28 dias vale o fck inteiro: a curva não cobra nem credita ganho posterior", () => {
    expect(resistenciaEsperada(30, 28, "normal")).toBe(30);
    expect(resistenciaEsperada(30, 91, "normal")).toBe(30);
  });

  it("antes de 1 dia, ou com fck inválido, não há valor esperado", () => {
    expect(resistenciaEsperada(30, 0, "normal")).toBeNull();
    expect(resistenciaEsperada(30, 0.5, "normal")).toBeNull();
    expect(resistenciaEsperada(0, 7, "normal")).toBeNull();
    expect(resistenciaEsperada(Number.NaN, 7, "normal")).toBeNull();
  });

  it("cimento não informado vale como normal", () => {
    expect([undefined, null, "", "outro", "rapido"].map(classeCimento)).toEqual(["normal", "normal", "normal", "normal", "rapido"]);
  });
});

describe("a ficha de compressão usa a mesma curva", () => {
  const ficha = (extra: Record<string, unknown>) =>
    calcular(FE07_COMPRESSAO_AXIAL, { material: "concreto", fck_projeto_mpa: 30, ...extra });

  it.each([20, 30, 35, 40, 50, 60, 80])("fck %i: mesmo valor na ficha e no gráfico, em toda idade e cimento", (fck) => {
    for (const cimento of ["lento", "normal", "rapido"] as const) {
      for (const idade of [1, 3, 7, 14, 21, 28, 63, 91]) {
        const r = ficha({ fck_projeto_mpa: fck, idade_dias: idade, classe_cimento: cimento });
        expect(r.fc_esperada_mpa).toBe(resistenciaEsperada(fck, idade, cimento));
      }
    }
  });

  it("ficha antiga, sem classe do cimento, usa cimento normal", () => {
    expect(ficha({ idade_dias: 7 }).fc_esperada_mpa).toBe(18.2);
  });

  it("solo-cimento é cobrado pela resistência de projeto inteira, em qualquer idade", () => {
    expect(ficha({ material: "estabilizado", fck_projeto_mpa: 2.1, idade_dias: 7 }).fc_esperada_mpa).toBe(2.1);
  });
});
