import { describe, it, expect } from "vitest";
import { parseEquipamentoIdentifier } from "../identifier";

describe("parseEquipamentoIdentifier (QR de equipamento)", () => {
  it("casa URL de detalhe do equipamento (formato do QR impresso)", () => {
    const uuid = "123e4567-e89b-12d3-a456-426614174000";
    expect(
      parseEquipamentoIdentifier(`https://pavicycle.app/equipamentos/${uuid}`)
    ).toEqual({ id: uuid });
    expect(
      parseEquipamentoIdentifier(`http://localhost:3000/equipamentos/${uuid}?x=1`)
    ).toEqual({ id: uuid });
  });

  it("casa código EQ-XXXXXX (digitação manual) em qualquer caixa", () => {
    expect(parseEquipamentoIdentifier("EQ-000042")).toEqual({ codigo: "EQ-000042" });
    expect(parseEquipamentoIdentifier("eq-42")).toEqual({ codigo: "EQ-42" });
  });

  it("casa UUID cru (colado)", () => {
    const uuid = "aabbccdd-0000-1111-2222-333344445555";
    expect(parseEquipamentoIdentifier(uuid)).toEqual({ id: uuid });
    expect(parseEquipamentoIdentifier(uuid.toUpperCase())).toEqual({ id: uuid });
  });

  it("retorna null para ticket de lote e lixo (fluxo original do /campo)", () => {
    expect(parseEquipamentoIdentifier("TICKET-DEMO-001")).toBeNull();
    expect(parseEquipamentoIdentifier("123456")).toBeNull();
    expect(parseEquipamentoIdentifier("  ")).toBeNull();
    expect(parseEquipamentoIdentifier("https://pavicycle.app/lotes/abc")).toBeNull();
  });
});
