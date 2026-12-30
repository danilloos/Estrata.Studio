import { describe, it, expect } from "vitest";
import {
  calcularEscala,
  dominioDosPontos,
  passosDoEixo,
  projetar,
  textoExagero,
  trechosParaPrecarregar,
} from "../perfil_desenho";

const MARGEM = { esq: 50, dir: 10, topo: 10, base: 30 };
const BASE = { largura: 1000, alturaPadrao: 300, alturaMin: 160, alturaMax: 600, margem: MARGEM };

describe("dominioDosPontos", () => {
  it("junta todas as séries visíveis e ignora série vazia", () => {
    const d = dominioDosPontos([
      [
        { km: 20, cota: 100 },
        { km: 20.4, cota: 104 },
      ],
      [],
      [{ km: 19.9, cota: 98 }],
    ]);
    expect(d).toEqual({ kmMin: 19.9, kmMax: 20.4, cotaMin: 98, cotaMax: 104 });
  });

  it("sem ponto nenhum não há domínio", () => {
    expect(dominioDosPontos([[], []])).toBeNull();
  });
});

describe("calcularEscala: escala automática", () => {
  const dom = { kmMin: 20, kmMax: 21, cotaMin: 100, cotaMax: 110 };

  it("ajusta a cota ao que está visível, com folga, e usa a altura padrão", () => {
    const e = calcularEscala(dom, { ...BASE, exagero10: false });
    expect(e.plotLargura).toBe(940);
    expect(e.plotAltura).toBe(300);
    expect(e.altura).toBe(340);
    expect(e.cotaIni).toBeLessThan(100);
    expect(e.cotaFim).toBeGreaterThan(110);
    expect(e.kmIni).toBe(20);
    expect(e.kmFim).toBe(21);
  });

  it("o exagero é a razão entre as escalas vertical e horizontal", () => {
    const e = calcularEscala(dom, { ...BASE, exagero10: false });
    const pxPorMetroH = 940 / 1000;
    const pxPorMetroV = 300 / (e.cotaFim - e.cotaIni);
    expect(e.exagero).toBeCloseTo(pxPorMetroV / pxPorMetroH, 6);
    expect(e.exageroPedidoCabe).toBe(true);
  });

  it("projeta o km e a cota nas coordenadas do desenho (cota maior fica mais acima)", () => {
    const e = calcularEscala(dom, { ...BASE, exagero10: false });
    const a = projetar(e, 20, e.cotaIni);
    const b = projetar(e, 21, e.cotaFim);
    expect(a).toEqual({ x: MARGEM.esq, y: MARGEM.topo + 300 });
    expect(b.x).toBeCloseTo(MARGEM.esq + 940, 6);
    expect(b.y).toBeCloseTo(MARGEM.topo, 6);
  });

  it("um ponto só ou cota constante não quebra a escala", () => {
    const e = calcularEscala({ kmMin: 20, kmMax: 20, cotaMin: 100, cotaMax: 100 }, { ...BASE, exagero10: false });
    expect(e.kmFim).toBeGreaterThan(e.kmIni);
    expect(e.cotaFim).toBeGreaterThan(e.cotaIni);
    expect(Number.isFinite(projetar(e, 20, 100).x)).toBe(true);
    expect(Number.isFinite(projetar(e, 20, 100).y)).toBe(true);
  });
});

describe("calcularEscala: Exagero 10x", () => {
  it("a escala vertical é 10 vezes a horizontal e a altura acompanha a cota", () => {
    // 1 km em 940 px: 0,94 px/m na horizontal, 9,4 px/m na vertical. 20 m de cota (com folga) pedem cerca de 188 px.
    const dom = { kmMin: 20, kmMax: 21, cotaMin: 100, cotaMax: 118 };
    const e = calcularEscala(dom, { ...BASE, exagero10: true });
    expect(e.exagero).toBeCloseTo(10, 6);
    expect(e.exageroPedidoCabe).toBe(true);
    expect(e.plotAltura).toBeGreaterThanOrEqual(160);
    expect(e.plotAltura).toBeLessThanOrEqual(600);
    expect(e.plotAltura / (e.cotaFim - e.cotaIni)).toBeCloseTo(9.4, 6);
  });

  it("cota quase plana: a altura mínima vale e a janela de cota se abre ao redor, mantendo 10x", () => {
    const dom = { kmMin: 20, kmMax: 21, cotaMin: 100, cotaMax: 101 };
    const e = calcularEscala(dom, { ...BASE, exagero10: true });
    expect(e.plotAltura).toBe(160);
    expect(e.exagero).toBeCloseTo(10, 6);
    expect(e.cotaIni).toBeLessThan(100);
    expect(e.cotaFim).toBeGreaterThan(101);
  });

  it("cota que não cabe a 10x: usa a altura máxima e diz o exagero real, menor que 10", () => {
    const dom = { kmMin: 20, kmMax: 21, cotaMin: 0, cotaMax: 400 };
    const e = calcularEscala(dom, { ...BASE, exagero10: true });
    expect(e.plotAltura).toBe(600);
    expect(e.exageroPedidoCabe).toBe(false);
    expect(e.exagero).toBeLessThan(10);
  });
});

describe("textoExagero", () => {
  it("diz sempre o exagero vertical em uso, em pt-BR", () => {
    const base = { exagero: 10, exageroPedidoCabe: true };
    expect(textoExagero({ ...base }, true)).toBe("Exagero vertical: 10x");
    expect(textoExagero({ exagero: 37.46, exageroPedidoCabe: true }, false)).toBe("Exagero vertical: 37,5x (automático)");
    expect(textoExagero({ exagero: 6.25, exageroPedidoCabe: false }, true)).toBe(
      "Exagero vertical: 6,3x (o perfil não cabe a 10x)"
    );
  });
});

describe("passosDoEixo", () => {
  it("escolhe marcas redondas dentro do intervalo", () => {
    expect(passosDoEixo(20, 21, 5)).toEqual([20, 20.2, 20.4, 20.6, 20.8, 21]);
    expect(passosDoEixo(97, 112, 5)).toEqual([100, 105, 110]);
  });
});

describe("trechosParaPrecarregar", () => {
  it("meio da lista: o anterior e o seguinte", () => {
    expect(trechosParaPrecarregar(3, 7)).toEqual([2, 4]);
  });
  it("primeiro trecho não tem anterior", () => {
    expect(trechosParaPrecarregar(0, 7)).toEqual([1]);
  });
  it("último trecho não tem seguinte", () => {
    expect(trechosParaPrecarregar(6, 7)).toEqual([5]);
  });
  it("um trecho só não tem vizinho; índice fora da lista também não", () => {
    expect(trechosParaPrecarregar(0, 1)).toEqual([]);
    expect(trechosParaPrecarregar(9, 3)).toEqual([]);
    expect(trechosParaPrecarregar(0, 0)).toEqual([]);
  });
});
