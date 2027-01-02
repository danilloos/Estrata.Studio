import { describe, expect, it } from "vitest";
import { passaDoQueFalta, pedidoEmAberto, resumoPedido, situacaoEntrega, somaACaminho, type EntregaEntrada } from "../pedido";

describe("pedidoEmAberto", () => {
  it("pedido encerrado não está em aberto", () => {
    expect(pedidoEmAberto({ encerrado: true, quantidadeT: 100, recebidoT: 10 })).toBe(false);
  });

  it("recebido igual à quantidade não está em aberto", () => {
    expect(pedidoEmAberto({ encerrado: false, quantidadeT: 100, recebidoT: 100 })).toBe(false);
  });

  it("a caminho com recebido menor está em aberto", () => {
    expect(pedidoEmAberto({ encerrado: false, quantidadeT: 100, recebidoT: 99.9 })).toBe(true);
  });
});

describe("passaDoQueFalta", () => {
  it("passa do que falta com arredondamento a 3 casas", () => {
    expect(passaDoQueFalta(30.0004, 30)).toBe(false);
    expect(passaDoQueFalta(30.001, 30)).toBe(true);
    expect(passaDoQueFalta(20, 30)).toBe(false);
  });
});

const caminho = (previstaT: number): EntregaEntrada => ({ previstaT, cancelada: false, recebimento: null });
const chegou = (previstaT: number, pesoT: number): EntregaEntrada => ({ previstaT, cancelada: false, recebimento: { pesoT, anulado: false } });
const anulada = (previstaT: number): EntregaEntrada => ({ previstaT, cancelada: false, recebimento: { pesoT: 0, anulado: true } });
const cancelada = (previstaT: number): EntregaEntrada => ({ previstaT, cancelada: true, recebimento: null });
const situadas = (entregas: EntregaEntrada[]) => entregas.map((e) => ({ ...e, situacao: situacaoEntrega(e) }));
const pedido = (entregas: EntregaEntrada[], extra: { quantidadeT?: number; encerrado?: boolean } = {}) =>
  resumoPedido({ quantidadeT: 120, encerrado: false, entregas: situadas(entregas), ...extra });

describe("situacaoEntrega", () => {
  it("sem chegada válida e não cancelada está a caminho", () => {
    expect(situacaoEntrega(caminho(30))).toBe("a_caminho");
  });

  it("chegada confirmada vale: recebida", () => {
    expect(situacaoEntrega(chegou(30, 29.6))).toBe("recebida");
  });

  it("chegada anulada volta a valer como a caminho", () => {
    expect(situacaoEntrega(anulada(30))).toBe("a_caminho");
  });

  it("cancelada vence, mesmo com chegada anulada", () => {
    expect(situacaoEntrega(cancelada(30))).toBe("cancelada");
    expect(situacaoEntrega({ cancelada: true, recebimento: { pesoT: 0, anulado: true } })).toBe("cancelada");
  });
});

describe("somaACaminho", () => {
  it("soma só o que está a caminho, com a quantidade prevista", () => {
    expect(somaACaminho(situadas([chegou(30.5, 30.5), caminho(30), cancelada(10), caminho(0.1), caminho(0.2)]))).toBe(30.3);
  });

  it("vazio é zero", () => {
    expect(somaACaminho([])).toBe(0);
  });
});

describe("resumoPedido", () => {
  it("sem entrega: pedido, e falta embarcar tudo", () => {
    expect(pedido([])).toEqual({ situacao: "pedido", recebidoT: 0, aCaminhoT: 0, faltaT: 120 });
  });

  it("com caminhão a caminho: a caminho", () => {
    expect(pedido([caminho(30)])).toMatchObject({ situacao: "a_caminho", aCaminhoT: 30, faltaT: 90 });
  });

  it("recebido em parte: chegou, nada a caminho e soma abaixo da pedida", () => {
    expect(pedido([chegou(30.5, 30.5), chegou(29.8, 29.8)])).toEqual({ situacao: "recebido_em_parte", recebidoT: 60.3, aCaminhoT: 0, faltaT: 59.7 });
  });

  it("recebido em parte com outro caminhão a caminho continua a caminho", () => {
    expect(pedido([chegou(30.5, 30.5), caminho(30)])).toMatchObject({ situacao: "a_caminho", recebidoT: 30.5, aCaminhoT: 30, faltaT: 59.5 });
  });

  it("recebido: soma recebida igual ou acima da pedida", () => {
    expect(pedido([chegou(60, 60), chegou(60, 61.2)])).toMatchObject({ situacao: "recebido", recebidoT: 121.2, faltaT: 0 });
  });

  it("vale o peso da balança, não a previsão", () => {
    expect(pedido([chegou(30, 29.6)]).recebidoT).toBe(29.6);
  });

  it("chegada anulada não soma como recebida e conta como a caminho", () => {
    expect(pedido([anulada(30)])).toMatchObject({ situacao: "a_caminho", recebidoT: 0, aCaminhoT: 30 });
  });

  it("entrega cancelada não entra em nada", () => {
    expect(pedido([cancelada(30)])).toEqual({ situacao: "pedido", recebidoT: 0, aCaminhoT: 0, faltaT: 120 });
  });

  it("encerrado vence qualquer outra situação", () => {
    expect(pedido([chegou(30, 30)], { encerrado: true }).situacao).toBe("encerrado");
    expect(pedido([chegou(120, 120)], { encerrado: true }).situacao).toBe("encerrado");
    expect(pedido([], { encerrado: true }).situacao).toBe("encerrado");
  });

  it("falta embarcar nunca fica negativa", () => {
    expect(pedido([chegou(100, 100), caminho(50)]).faltaT).toBe(0);
  });
});
