import { describe, it, expect } from "vitest";
import {
  DOSAGEM_TRANSICOES,
  isDosagemStatus,
  podeTransitarDosagem,
  exigeJustificativaDosagem,
} from "../status";

describe("isDosagemStatus", () => {
  it("aceita os 4 status canônicos", () => {
    expect(isDosagemStatus("rascunho")).toBe(true);
    expect(isDosagemStatus("valido")).toBe(true);
    expect(isDosagemStatus("aprovado")).toBe(true);
    expect(isDosagemStatus("obsoleto")).toBe(true);
  });

  it("rejeita string fora do domínio", () => {
    expect(isDosagemStatus("pendente")).toBe(false);
  });
});

describe("podeTransitarDosagem — máquina de estados", () => {
  it("rascunho → valido/obsoleto permitidos", () => {
    expect(podeTransitarDosagem("rascunho", "valido")).toBe(true);
    expect(podeTransitarDosagem("rascunho", "obsoleto")).toBe(true);
  });

  it("rascunho → aprovado NÃO permitido (pula validação)", () => {
    expect(podeTransitarDosagem("rascunho", "aprovado")).toBe(false);
  });

  it("valido → aprovado/obsoleto permitidos", () => {
    expect(podeTransitarDosagem("valido", "aprovado")).toBe(true);
    expect(podeTransitarDosagem("valido", "obsoleto")).toBe(true);
  });

  it("aprovado → obsoleto é a única saída (nunca volta)", () => {
    expect(podeTransitarDosagem("aprovado", "obsoleto")).toBe(true);
    expect(podeTransitarDosagem("aprovado", "valido")).toBe(false);
    expect(podeTransitarDosagem("aprovado", "rascunho")).toBe(false);
  });

  it("obsoleto é terminal", () => {
    expect(DOSAGEM_TRANSICOES.obsoleto).toEqual([]);
  });
});

describe("exigeJustificativaDosagem — P4 gate + default", () => {
  it("aprovado sem gate → default false (GATE_DEFAULTS.aprovar_dosagem)", () => {
    expect(exigeJustificativaDosagem("aprovado")).toBe(false);
  });

  it("aprovado com gate.exigeJustificativa=true → true", () => {
    expect(exigeJustificativaDosagem("aprovado", { exigeJustificativa: true })).toBe(true);
  });

  it("aprovado com gate.exigeJustificativa=false → false", () => {
    expect(exigeJustificativaDosagem("aprovado", { exigeJustificativa: false })).toBe(false);
  });

  it("obsoleto sempre exige, independente de gate (não é gate configurável)", () => {
    expect(exigeJustificativaDosagem("obsoleto")).toBe(true);
    expect(exigeJustificativaDosagem("obsoleto", { exigeJustificativa: false })).toBe(true);
  });

  it("valido nunca exige", () => {
    expect(exigeJustificativaDosagem("valido")).toBe(false);
  });
});
