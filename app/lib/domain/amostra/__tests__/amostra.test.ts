import { describe, expect, it } from "vitest";
import { FICHA_CATALOG } from "@/lib/domain/ficha_catalogo";
import { codigoDoQr, ENSAIO_ROTULO, ENSAIOS_DO_MATERIAL, exigeAmostra, materialDaFicha, registroTardio, rotuloChegada, rotuloOrigem, textoDoLaudo } from "../amostra";

describe("amostra colhida: regras puras", () => {
  it("todo ensaio oferecido existe no catálogo e tem nome", () => {
    for (const fe of Object.values(ENSAIOS_DO_MATERIAL).flat()) {
      expect(FICHA_CATALOG[fe], fe).toBeDefined();
      expect(ENSAIO_ROTULO[fe], fe).toBeTruthy();
    }
  });
  it("umidade aceita amostra e não exige; ensaio de pista e de concreto não usam", () => {
    expect(materialDaFicha("FE36")).toBe("solo_agregado");
    expect(exigeAmostra("FE36")).toBe(false);
    expect(exigeAmostra("FE20")).toBe(true);
    expect(materialDaFicha("FE22")).toBeNull();
    expect(exigeAmostra("FE07")).toBe(false);
  });
  it("lê só o código de amostra no QR", () => {
    expect(codigoDoQr(" am-000012 ")).toBe("AM-000012");
    expect(codigoDoQr("AM-12")).toBeNull();
    expect(codigoDoQr("https://exemplo.invalid/AM-000012")).toBeNull();
  });
  it("rótulos: pista da mistura e outro problema com texto", () => {
    expect(rotuloOrigem("mistura", "pista")).toMatch(/vibroacabadora/);
    expect(rotuloOrigem("solo_agregado", "pista")).toBe("Pista");
    expect(rotuloChegada("outra", "Sem etiqueta")).toBe("Sem etiqueta");
  });
  it("laudo mostra código, origem e registro tardio", () => {
    const a = { codigo: "AM-000001", origem: "Pista", local: "km 12", colhidaEm: "2026-12-20T12:00:00Z" };
    expect(textoDoLaudo({ ...a, tardio: false })).toMatch(/^AM-000001, colhida em .*Pista: km 12$/);
    expect(textoDoLaudo({ ...a, tardio: true })).toMatch(/registrada depois de aberta a ficha$/);
    expect(registroTardio("2026-12-21T00:00:00Z", "2026-12-20T00:00:00Z")).toBe(true);
    expect(registroTardio("2026-12-19T00:00:00Z", "2026-12-20T00:00:00Z")).toBe(false);
  });
});
