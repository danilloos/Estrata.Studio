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

describe("podeConferir da janela e do testemunho", () => {
  const base = { camadas: [{ profDe: 0, profAte: 0.5 }], profFinal: 0.5, temBoletimPdf: true };
  const completa = {
    tipo: "pavimento" as const, rodovia: "BR-999/BA", km: 20, via: "principal", tipoPista: "dupla", faixa: "faixa_1", sentido: "crescente",
    lado: null, comprimentoCm: 40, larguraCm: 40, defeitos: ["sem_defeito"], temFoto: true,
  };
  const vazia = {
    tipo: "pavimento" as const, rodovia: " ", km: null, via: null, tipoPista: null, faixa: null, sentido: null,
    lado: null, comprimentoCm: null, larguraCm: null, defeitos: [], temFoto: false,
  };

  it("janela completa passa; vazia diz tudo o que falta de uma vez, com a foto", () => {
    expect(podeConferir({ ...base, pavimento: completa })).toEqual({ ok: true });
    expect(podeConferir({ ...base, temBoletimPdf: false, pavimento: vazia })).toEqual({
      ok: false,
      motivos: [
        "Anexe o PDF do boletim.",
        "Anexe uma foto da janela.",
        "Informe a rodovia.",
        "Informe o km.",
        "Informe a via (principal, marginal ou alça).",
        "Informe a pista (simples ou dupla).",
        "Informe a faixa.",
        "Informe o sentido.",
        "Informe o comprimento da janela.",
        "Informe a largura da janela.",
        'Marque os defeitos da superfície, ou "Sem defeito".',
      ],
    });
  });

  it("acostamento pede o lado direito ou esquerdo; eixo não serve", () => {
    const motivos = ["Informe o lado do acostamento (LD ou LE)."];
    for (const lado of [null, "eixo"]) {
      expect(podeConferir({ ...base, pavimento: { ...completa, faixa: "acostamento", lado } })).toEqual({ ok: false, motivos });
    }
    expect(podeConferir({ ...base, pavimento: { ...completa, faixa: "acostamento", lado: "LE" } })).toEqual({ ok: true });
  });

  it("testemunho pede o local, mas não tamanho, defeitos nem a foto da janela", () => {
    const semJanela = { comprimentoCm: null, larguraCm: null, defeitos: [], temFoto: false };
    expect(podeConferir({ ...base, pavimento: { ...completa, ...semJanela, tipo: "testemunho" } })).toEqual({ ok: true });
    expect(podeConferir({ ...base, pavimento: { ...completa, ...semJanela, tipo: "testemunho", faixa: null } })).toEqual({ ok: false, motivos: ["Informe a faixa."] });
  });
});
