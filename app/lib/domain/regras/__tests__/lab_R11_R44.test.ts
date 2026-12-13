import { describe, expect, it } from "vitest";
import {
  REGRAS_R11_R44,
  avaliaEnsaio,
  getRegraNumericaPorParametro,
  type RegraNormativa,
} from "../lab_R11_R44";

const REFERENCIA_TOLERANCIA = 100;

const getRegra = (id: string) => REGRAS_R11_R44.find((r) => r.id === id);

/** Deriva {valorAprovado, valorReprovado} a partir do operador da regra. */
function casosPara(regra: RegraNormativa): { aprovado: number; reprovado: number; referencia?: number } {
  switch (regra.operador) {
    case "min":
      return { aprovado: (regra.valMin ?? 0) + 1, reprovado: (regra.valMin ?? 0) - 1 };
    case "max":
      return { aprovado: (regra.valMax ?? 0) - 1, reprovado: (regra.valMax ?? 0) + 1 };
    case "faixa":
      return {
        aprovado: ((regra.valMin ?? 0) + (regra.valMax ?? 0)) / 2,
        reprovado: (regra.valMin ?? 0) - 1,
      };
    case "booleano":
      return {
        aprovado: (regra.valorBooleano ?? true) ? 1 : 0,
        reprovado: (regra.valorBooleano ?? true) ? 0 : 1,
      };
    case "tolerancia":
      return {
        aprovado: REFERENCIA_TOLERANCIA,
        reprovado: REFERENCIA_TOLERANCIA + (regra.valTolerancia ?? 0) + 1,
        referencia: REFERENCIA_TOLERANCIA,
      };
  }
}

describe("REGRAS_R11_R44 — catálogo", () => {
  it("tem exatamente 34 regras (R11–R44)", () => {
    expect(REGRAS_R11_R44).toHaveLength(34);
  });

  it("IDs são únicos e sequenciais R11..R44", () => {
    const ids = REGRAS_R11_R44.map((r) => r.id);
    expect(new Set(ids).size).toBe(34);
    const esperado = Array.from({ length: 34 }, (_, i) => `R${i + 11}`);
    expect(ids).toEqual(esperado);
  });

  it("toda regra tem ao menos uma aplicaA", () => {
    for (const regra of REGRAS_R11_R44) {
      expect(regra.aplicaA.length).toBeGreaterThan(0);
    }
  });
});

describe("getRegraNumericaPorParametro", () => {
  it("resolve regra min/max/faixa pelo parametro", () => {
    expect(getRegraNumericaPorParametro("estabilidade_marshall_polimero")?.id).toBe("R16");
    expect(getRegraNumericaPorParametro("los_angeles_microrrevestimento")?.id).toBe("R31");
    expect(getRegraNumericaPorParametro("penetracao_cap_polimero")?.id).toBe("R11");
  });

  it("não resolve regra booleana (R30/R44)", () => {
    expect(getRegraNumericaPorParametro("permite_aplicacao_frio_wma")).toBeUndefined();
    expect(getRegraNumericaPorParametro("controle_deflectometrico_pmq")).toBeUndefined();
  });

  it("não resolve regra de tolerância (R33/R38/R39)", () => {
    expect(getRegraNumericaPorParametro("teor_ligante_microrrevestimento")).toBeUndefined();
    expect(getRegraNumericaPorParametro("taxa_ligante_ts")).toBeUndefined();
  });

  it("retorna undefined para parametro sem regra", () => {
    expect(getRegraNumericaPorParametro("nao_existe")).toBeUndefined();
  });
});

describe.each(REGRAS_R11_R44)("avaliaEnsaio — $id ($norma)", (regra) => {
  const { aprovado, reprovado, referencia } = casosPara(regra);

  it("aprova valor dentro do limite normativo", () => {
    const resultado = avaliaEnsaio(aprovado, regra, referencia);
    expect(resultado.aprovado).toBe(true);
    expect(resultado.calculo?.norm).toBe(regra.norma);
  });

  it("reprova valor fora do limite normativo", () => {
    const resultado = avaliaEnsaio(reprovado, regra, referencia);
    expect(resultado.aprovado).toBe(false);
  });
});

describe("avaliaEnsaio — margem numérica", () => {
  it("margem positiva quando dentro da faixa (R11 penetração)", () => {
    const r11 = getRegra("R11")!;
    const resultado = avaliaEnsaio(55, r11);
    expect(resultado.margem).toBeGreaterThan(0);
  });

  it("margem negativa quando abaixo do mínimo (R16 estabilidade Marshall)", () => {
    const r16 = getRegra("R16")!;
    const resultado = avaliaEnsaio(400, r16);
    expect(resultado.margem).toBeLessThan(0);
    expect(resultado.aprovado).toBe(false);
  });

  it("margem null para regra booleana", () => {
    const r44 = getRegra("R44")!;
    expect(avaliaEnsaio(1, r44).margem).toBeNull();
  });

  it("tolerância sem valorReferencia reprova com margem null", () => {
    const r33 = getRegra("R33")!;
    const resultado = avaliaEnsaio(5.2, r33);
    expect(resultado.aprovado).toBe(false);
    expect(resultado.margem).toBeNull();
  });

  it("tolerância no limite exato é aprovada (margem = 0)", () => {
    const r38 = getRegra("R38")!;
    const resultado = avaliaEnsaio(1.5 + 0.2, r38, 1.5);
    expect(resultado.aprovado).toBe(true);
    expect(resultado.margem).toBeCloseTo(0);
  });

  it("faixa no limite exato (borda) é aprovada", () => {
    const r15 = getRegra("R15")!;
    expect(avaliaEnsaio(3, r15).aprovado).toBe(true);
    expect(avaliaEnsaio(5, r15).aprovado).toBe(true);
  });
});

describe("avaliaEnsaio — CalcResultado (contrato CalcPopover)", () => {
  it("retorna vars e norm preenchidos para regra min", () => {
    const r18 = getRegra("R18")!;
    const resultado = avaliaEnsaio(20, r18);
    expect(resultado.calculo?.vars.length).toBeGreaterThan(0);
    expect(resultado.calculo?.norm).toBe("Asfalto-borracha");
    expect(resultado.calculo?.value).toContain("%");
  });
});
