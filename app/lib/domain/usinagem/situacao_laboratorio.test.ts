import { describe, it, expect } from "vitest";
import { situacaoDosCriterios, SITUACAO_LABORATORIO_LABEL } from "./media_lote";

/**
 * Situação do laboratório do lote para quem não vê relatórios (fiscal da usina): uma palavra só,
 * tirada dos MESMOS critérios da média do lote (teor FE20 e espessura FE22). Sem número.
 */
describe("situacaoDosCriterios", () => {
  it("os dois critérios aprovados: aprovado", () => {
    expect(situacaoDosCriterios(["aprovado", "aprovado"])).toBe("aprovado");
  });

  it("qualquer critério reprovado: reprovado (mesmo que o outro não esteja avaliado)", () => {
    expect(situacaoDosCriterios(["reprovado", "aprovado"])).toBe("reprovado");
    expect(situacaoDosCriterios(["nao_avaliado", "reprovado"])).toBe("reprovado");
  });

  it("falta avaliar algum critério e nenhum reprovou: aguardando", () => {
    expect(situacaoDosCriterios(["aprovado", "nao_avaliado"])).toBe("aguardando");
    expect(situacaoDosCriterios(["nao_avaliado", "nao_avaliado"])).toBe("aguardando");
    expect(situacaoDosCriterios([])).toBe("aguardando");
  });

  it("rótulos em português, curtos", () => {
    expect(SITUACAO_LABORATORIO_LABEL).toEqual({
      aprovado: "Aprovado",
      reprovado: "Reprovado",
      aguardando: "Aguardando laboratório",
    });
  });
});
