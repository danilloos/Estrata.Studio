import { describe, expect, it } from "vitest";
import { blocoDaAssinatura, decididaAntesDaAssinatura, pdfLiberado, recusaDaAssinatura } from "../assinatura";

const assinatura = { nome: "Pessoa Exemplo", funcao: "Laboratorista responsável", laboratorio: "Laboratório Exemplo", em: "2031-08-02T15:30:00Z" };
const nunca = { assinatura: null, anulada: false };
const anulada = { assinatura: null, anulada: true };
const assinada = { assinatura, anulada: false };

describe("pdfLiberado", () => {
  it("assinada: sai em qualquer situação", () => {
    for (const s of ["em_ensaio", "validado", "reprovado", "repetido"]) expect(pdfLiberado(s, assinada)).toBe(true);
  });

  it("sem assinatura: só a ficha decidida antes da assinatura existir", () => {
    for (const s of ["rascunho", "em_coleta", "em_ensaio", "repetido", "descartado"]) expect(pdfLiberado(s, nunca)).toBe(false);
    for (const s of ["validado", "reprovado"]) expect(pdfLiberado(s, nunca)).toBe(true);
  });

  it("assinatura anulada não vira ficha antiga", () => {
    expect(pdfLiberado("validado", anulada)).toBe(false);
    expect(decididaAntesDaAssinatura("validado", anulada)).toBeNull();
  });

  it("leitura que falhou não libera", () => {
    expect(pdfLiberado("validado", null)).toBe(false);
  });
});

describe("blocoDaAssinatura", () => {
  it("mostra nome, função, laboratório, data e hora de Brasília", () => {
    const b = blocoDaAssinatura("validado", assinada)!;
    expect(b.pares.map((p) => p.valor)).toEqual([
      "Pessoa Exemplo",
      "Laboratorista responsável",
      "Laboratório Exemplo",
      "02/08/2031 12:30 (horário de Brasília)",
    ]);
    expect(b.nota).toMatch(/eletronicamente/);
  });

  it("ficha decidida antes: só a nota", () => {
    expect(blocoDaAssinatura("validado", nunca)).toEqual({ pares: [], nota: "Validada antes da assinatura eletrônica." });
    expect(blocoDaAssinatura("reprovado", nunca)?.nota).toBe("Reprovada antes da assinatura eletrônica.");
    expect(blocoDaAssinatura("em_ensaio", nunca)).toBeNull();
  });
});

describe("recusaDaAssinatura", () => {
  it("repete a frase do banco quando é conhecida e troca o resto", () => {
    expect(recusaDaAssinatura({ code: "23514", message: "Ligue a ficha à amostra ensaiada antes de assinar." })).toBe(
      "Ligue a ficha à amostra ensaiada antes de assinar."
    );
    expect(recusaDaAssinatura({ code: "40001", message: "x" })).toMatch(/Recarregue a página/);
    expect(recusaDaAssinatura({ code: "XX000", message: "texto do Postgres" })).not.toContain("Postgres");
    expect(recusaDaAssinatura({ code: "P0002", message: "x" })).toMatch(/não encontrada/);
  });
});
