import { describe, expect, it } from "vitest";
import { diferencaPct, situacaoConta } from "../conta";

describe("situacaoConta", () => {
  it("sem medição que abre a conta não há saldo", () => {
    expect(situacaoConta({ saldoT: null, minimoT: 40 })).toBe("nao_aberta");
  });

  it("saldo negativo é divergência, com ou sem mínimo", () => {
    expect(situacaoConta({ saldoT: -0.001, minimoT: null })).toBe("divergencia");
    expect(situacaoConta({ saldoT: -5, minimoT: 40 })).toBe("divergencia");
  });

  it("abaixo do mínimo é saldo baixo; igual ao mínimo ou sem mínimo está em dia", () => {
    expect(situacaoConta({ saldoT: 39.999, minimoT: 40 })).toBe("saldo_baixo");
    expect(situacaoConta({ saldoT: 40, minimoT: 40 })).toBe("em_dia");
    expect(situacaoConta({ saldoT: 0, minimoT: null })).toBe("em_dia");
    expect(situacaoConta({ saldoT: 0, minimoT: 0 })).toBe("em_dia");
  });
});

describe("diferencaPct", () => {
  it("diferença sobre o saldo teórico, com sinal", () => {
    expect(diferencaPct(-2.1, 110.1)).toBeCloseTo(-1.907, 3);
    expect(diferencaPct(5, 100)).toBe(5);
  });

  it("sem teórico, ou teórico zero ou negativo, não há porcentagem", () => {
    expect(diferencaPct(-2, null)).toBeNull();
    expect(diferencaPct(null, 100)).toBeNull();
    expect(diferencaPct(3, 0)).toBeNull();
    expect(diferencaPct(3, -10)).toBeNull();
  });
});
