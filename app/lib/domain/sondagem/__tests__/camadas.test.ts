import { describe, it, expect } from "vitest";
import { verificarCamadas, podeConferir } from "../camadas";

describe("verificarCamadas — §Sondagens §7 (conferida)", () => {
  it("cobertura contínua 0..prof_final não tem problema", () => {
    expect(verificarCamadas([{ profDe: 0, profAte: 1.5 }, { profDe: 1.5, profAte: 10.45 }], 10.45)).toEqual([]);
  });
  it("aponta lacuna com o intervalo exato (Review Focus 2)", () => {
    expect(verificarCamadas([{ profDe: 0, profAte: 1 }, { profDe: 2, profAte: 5 }], 5))
      .toEqual([{ tipo: "lacuna", de: 1, ate: 2 }]);
  });
  it("aponta camada começando abaixo da boca e aquém do fundo", () => {
    expect(verificarCamadas([{ profDe: 0.2, profAte: 3 }], 5)).toEqual([
      { tipo: "lacuna", de: 0, ate: 0.2 }, { tipo: "aquem_do_fundo", de: 3, ate: 5 },
    ]);
  });
  it("aponta sobreposição", () => {
    expect(verificarCamadas([{ profDe: 0, profAte: 3 }, { profDe: 2, profAte: 5 }], 5))
      .toEqual([{ tipo: "sobreposicao", de: 2, ate: 3 }]);
  });
  it("tolera ruído de 1 cm de digitação", () => {
    expect(verificarCamadas([{ profDe: 0, profAte: 1.0 }, { profDe: 1.005, profAte: 2 }], 2)).toEqual([]);
  });
  it("podeConferir exige PDF e cobertura, listando todos os motivos", () => {
    expect(podeConferir({ camadas: [{ profDe: 0, profAte: 1 }], profFinal: 2, temBoletimPdf: false })).toEqual({
      ok: false,
      motivos: ["Anexe o PDF do boletim.", "Camadas não chegam ao fundo do furo: faltam 1,00–2,00 m."],
    });
    expect(podeConferir({ camadas: [{ profDe: 0, profAte: 2 }], profFinal: 2, temBoletimPdf: true })).toEqual({ ok: true });
  });
});
