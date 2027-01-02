import { describe, it, expect } from "vitest";
import { SITUACAO_CONTRATO_BADGE, formatPreco, formatTotal, rotuloValor, situacaoContrato, totalContrato } from "../contrato";

/** "Hoje" é sempre passado como parâmetro: a tela o calcula em America/Bahia. */
const HOJE = "2027-03-10";

describe("situacaoContrato", () => {
  it("vigente quando faltam mais de 60 dias", () => {
    expect(situacaoContrato("2027-01-01", "2027-06-01", null, HOJE)).toBe("vigente");
  });

  it("vence em até 60 dias: o 60º dia ainda conta e o 61º não", () => {
    expect(situacaoContrato("2027-01-01", "2027-05-09", null, HOJE)).toBe("vence_em_60_dias");
    expect(situacaoContrato("2027-01-01", "2027-05-10", null, HOJE)).toBe("vigente");
  });

  it("o contrato que vence hoje ainda vale até o fim do dia", () => {
    expect(situacaoContrato("2027-01-01", HOJE, null, HOJE)).toBe("vence_em_60_dias");
  });

  it("vencido no dia seguinte ao fim da vigência", () => {
    expect(situacaoContrato("2026-01-01", "2027-03-09", null, HOJE)).toBe("vencido");
  });

  it("ainda não iniciado antes do começo da vigência", () => {
    expect(situacaoContrato("2027-03-11", "2027-12-31", null, HOJE)).toBe("nao_iniciado");
  });

  it("encerrado vale mais que qualquer data", () => {
    expect(situacaoContrato("2027-01-01", "2027-12-31", "2027-02-01T12:00:00Z", HOJE)).toBe("encerrado");
    expect(situacaoContrato("2025-01-01", "2026-12-31", "2026-06-01T12:00:00Z", HOJE)).toBe("encerrado");
  });

  it("cada situação tem rótulo e selo do StatusBadge", () => {
    expect(Object.keys(SITUACAO_CONTRATO_BADGE).sort()).toEqual(["encerrado", "nao_iniciado", "vence_em_60_dias", "vencido", "vigente"]);
    expect(SITUACAO_CONTRATO_BADGE.vence_em_60_dias.label).toBe("Vence em até 60 dias");
  });
});

describe("totalContrato", () => {
  it("valor total é a soma dos serviços com o preço vigente, com os aditivos", () => {
    const servicos = [
      { quantidade: 100, preco: 10.5 }, // 1.050,00
      { quantidade: 2.5, preco: 400 }, // 1.000,00
      // aditivo de quantidade: outra linha do mesmo código
      { quantidade: 50, preco: 10.5 }, // 525,00
    ];
    expect(totalContrato(servicos)).toBe(2575);
  });

  it("serviço sem preço não soma", () => {
    expect(totalContrato([{ quantidade: 10, preco: 3 }, { quantidade: 999, preco: null }])).toBe(30);
  });

  it("sem serviço a soma é zero", () => {
    expect(totalContrato([])).toBe(0);
  });

  it("arredonda em centavos, sem erro de ponto flutuante", () => {
    expect(totalContrato([{ quantidade: 3, preco: 0.1 }, { quantidade: 3, preco: 0.2 }])).toBe(0.9);
  });
});

describe("rotuloValor", () => {
  it('preço negado mostra "sem acesso ao valor"; serviço sem preço mostra "sem preço"', () => {
    expect(rotuloValor(null, false)).toBe("sem acesso ao valor");
    expect(rotuloValor(1234.5, false)).toBe("sem acesso ao valor");
    expect(rotuloValor(null, true)).toBe("sem preço");
    expect(rotuloValor(undefined, true)).toBe("sem preço");
    expect(rotuloValor(1234.5, true, formatTotal)).toBe("R$ 1.234,50");
  });
});

describe("formatação", () => {
  it("preço tem de 2 a 4 casas decimais", () => {
    expect(formatPreco(10)).toBe("R$ 10,00");
    expect(formatPreco(10.5)).toBe("R$ 10,50");
    expect(formatPreco(1234.5678)).toBe("R$ 1.234,5678");
    expect(formatPreco(0.125)).toBe("R$ 0,125");
  });

  it("total tem 2 casas", () => {
    expect(formatTotal(2575)).toBe("R$ 2.575,00");
  });
});
