/**
 * Textos e regras puras da emissão da ficha antes da validação (0228): a faixa do PDF, o rótulo do histórico
 * e quem precisa da marca.
 */
import { describe, it, expect } from "vitest";
import {
  BOTAO_PDF_NAO_VALIDADO,
  EVENTO_EMISSAO,
  MARCA_NAO_VALIDADO,
  autorDaEmissao,
  fichaPrecisaDeMarca,
  montarMarcaNaoValidado,
  textoDaFaixa,
} from "../emissao";
import { FICHA_STATUSES, FICHA_STATUS_LABEL } from "../status";

describe("fichaPrecisaDeMarca", () => {
  it("todo status diferente de validado precisa de marca (inclui reprovado, repetido e descartado)", () => {
    for (const s of FICHA_STATUSES) expect(fichaPrecisaDeMarca(s), s).toBe(s !== "validado");
  });
});

describe("montarMarcaNaoValidado", () => {
  const quando = new Date("2031-08-02T01:30:00Z");

  it("situação pelo rótulo de FICHA_STATUS_LABEL, nome de quem emitiu e data e hora de Brasília", () => {
    const m = montarMarcaNaoValidado("em_ensaio", "Maria Fictícia", quando);
    expect(m).toEqual({ situacao: FICHA_STATUS_LABEL.em_ensaio, emitidoPor: "Maria Fictícia", emitidoEm: "01/08/2031 22:30" });
  });

  it("cada status não validado usa o seu rótulo", () => {
    for (const s of FICHA_STATUSES.filter((x) => x !== "validado")) {
      expect(montarMarcaNaoValidado(s, "A", quando).situacao).toBe(FICHA_STATUS_LABEL[s]);
    }
  });

  it("sem nome (nulo, vazio ou só espaço) usa o rótulo neutro, nunca e-mail nem id", () => {
    for (const nome of [null, undefined, "", "   "]) {
      expect(montarMarcaNaoValidado("rascunho", nome, quando).emitidoPor).toBe("Usuário da obra");
    }
  });

  it("apara espaços do nome", () => {
    expect(montarMarcaNaoValidado("rascunho", "  Fulano  ", quando).emitidoPor).toBe("Fulano");
  });
});

describe("textoDaFaixa", () => {
  it("traz a marca, a situação, quem emitiu e quando", () => {
    const t = textoDaFaixa({ situacao: "Em ensaio", emitidoPor: "Maria Fictícia", emitidoEm: "01/08/2031 22:30" });
    expect(t).toContain(MARCA_NAO_VALIDADO);
    expect(t).toContain("Em ensaio");
    expect(t).toContain("Maria Fictícia");
    expect(t).toContain("01/08/2031 22:30");
  });
});

describe("rótulos", () => {
  it("botão e evento do histórico seguem o texto combinado", () => {
    expect(BOTAO_PDF_NAO_VALIDADO).toBe("Exportar PDF (não validado)");
    expect(EVENTO_EMISSAO).toBe("PDF não validado emitido");
    expect(MARCA_NAO_VALIDADO).toBe("NÃO VALIDADO");
  });

  it("autor da emissão: nome visível, ou rótulo neutro", () => {
    expect(autorDaEmissao({ emitido_por_nome: "Fulano" })).toBe("Fulano");
    expect(autorDaEmissao({ emitido_por_nome: null })).toBe("Usuário da obra");
  });
});
