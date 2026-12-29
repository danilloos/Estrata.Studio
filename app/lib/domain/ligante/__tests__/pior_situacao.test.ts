import { describe, expect, it } from "vitest";
import { piorSituacao } from "../conta";

describe("piorSituacao: a usina mostra a conta que mais pede atenção", () => {
  it("divergência, depois saldo baixo, depois conta não aberta, depois em dia", () => {
    expect(piorSituacao(["em_dia", "nao_aberta", "saldo_baixo", "divergencia"])).toBe("divergencia");
    expect(piorSituacao(["em_dia", "nao_aberta", "saldo_baixo"])).toBe("saldo_baixo");
    expect(piorSituacao(["em_dia", "nao_aberta"])).toBe("nao_aberta");
    expect(piorSituacao(["em_dia"])).toBe("em_dia");
  });
  it("sem conta nenhuma não há situação", () => expect(piorSituacao([])).toBeNull());
});
