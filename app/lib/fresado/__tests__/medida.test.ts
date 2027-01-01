import { describe, expect, it } from "vitest";
import { colunasDaMedida, explicacaoMassa, quantidadeDaLinha, textoMassa, textoQuantidade, MEDIDAS_FRESAGEM } from "../medida";

describe("medida do fresado", () => {
  it.each(MEDIDAS_FRESAGEM)("%s: o que grava é o que volta para a tela", (medida) => {
    expect(quantidadeDaLinha(colunasDaMedida(medida, 12.5))).toEqual({ medida, quantidade: 12.5 });
  });

  it("o texto diz a unidade e como foi medido", () => {
    expect(textoQuantidade({ medida: "peso", quantidade: 18.4 })).toBe("18,4 t na balança");
    expect(textoQuantidade({ medida: "volume_cortado", quantidade: 50 })).toBe("50 m³ cortados");
  });

  it("massa: cancelada diz que foi cancelada; sem cálculo mostra traço, nunca zero", () => {
    const massa = { massa_t: 75, densidade: 1.5, origem: "literatura" as const };
    expect(textoMassa({ massa, cancelado_em: null })).toBe("75,0 t");
    expect(textoMassa({ massa: null, cancelado_em: null })).toBe("—");
    expect(textoMassa({ massa: null, cancelado_em: "2027-01-01T00:00:00Z" })).toBe("Cancelada");
  });

  it("explica de onde veio a massa", () => {
    expect(explicacaoMassa({ massa_t: 1, densidade: null, origem: "balanca" })).toBe("Peso lido na balança.");
    expect(explicacaoMassa({ massa_t: 1, densidade: 1.62, origem: "campo" })).toContain("1,62 t/m³, densidade medida nesta obra");
    expect(explicacaoMassa({ massa_t: 1, densidade: 1.5, origem: "literatura" })).toContain("Confirme a densidade real");
  });
});
