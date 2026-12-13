import { describe, expect, it, beforeEach } from "vitest";
import {
  GEOMETRIA_PADRAO,
  limitarNaViewport,
  type PainelGeometria,
} from "@/lib/hooks/usePainelFlutuante";

/**
 * T-165 — o gesto de arrastar não é testável em jsdom (não há layout nem
 * ponteiro real), mas o LIMITE de viewport é lógica pura e é exatamente o que
 * machuca se estiver errado: um painel arrastado para fora da tela fica sem
 * alça alcançável, e o usuário perde o cadastro em andamento sem conseguir
 * trazer a janela de volta.
 */

const VIEWPORT = { w: 1280, h: 800 };
const PAINEL = { w: 880, h: 600 };

function comGeometria(x: number, y: number): PainelGeometria {
  return { ...GEOMETRIA_PADRAO, x, y };
}

describe("T-165 limitarNaViewport", () => {
  beforeEach(() => {
    window.innerWidth = VIEWPORT.w;
    window.innerHeight = VIEWPORT.h;
  });

  it("não mexe numa geometria que já cabe na tela", () => {
    const g = comGeometria(40, -30);
    // Arrange/Act
    const r = limitarNaViewport(g, PAINEL.w, PAINEL.h);
    // Assert: devolve a MESMA referência — é isso que deixa o setState
    // funcional sair sem re-render e evita loop de efeito.
    expect(r).toBe(g);
  });

  it("impede que o topo suba acima da viewport, senão a alça fica inalcançável", () => {
    const r = limitarNaViewport(comGeometria(0, -9999), PAINEL.w, PAINEL.h);
    // topo = vh/2 + y - h/2 ; com y no limite, topo = 0
    const topo = VIEWPORT.h / 2 + r.y - PAINEL.h / 2;
    expect(topo).toBe(0);
  });

  it("mantém parte do painel visível ao arrastar para a direita", () => {
    const r = limitarNaViewport(comGeometria(9999, 0), PAINEL.w, PAINEL.h);
    const esquerda = VIEWPORT.w / 2 + r.x - PAINEL.w / 2;
    expect(esquerda).toBeLessThanOrEqual(VIEWPORT.w - 80);
    expect(esquerda).toBeGreaterThan(0);
  });

  it("mantém parte do painel visível ao arrastar para a esquerda", () => {
    const r = limitarNaViewport(comGeometria(-9999, 0), PAINEL.w, PAINEL.h);
    const direita = VIEWPORT.w / 2 + r.x + PAINEL.w / 2;
    expect(direita).toBeGreaterThanOrEqual(80);
  });

  it("puxa de volta uma posição salva num monitor maior que a tela atual", () => {
    // Usuário salvou a geometria num monitor largo e reabriu num notebook.
    window.innerWidth = 900;
    window.innerHeight = 600;
    const r = limitarNaViewport(comGeometria(4000, 3000), PAINEL.w, PAINEL.h);

    // O invariante, não um número escolhido a dedo: sobra painel alcançável e
    // o topo continua dentro da tela.
    const esquerda = 900 / 2 + r.x - PAINEL.w / 2;
    const topo = 600 / 2 + r.y - PAINEL.h / 2;
    expect(esquerda).toBeLessThanOrEqual(900 - 80);
    expect(topo).toBeGreaterThanOrEqual(0);
    expect(topo).toBeLessThanOrEqual(600 - 80);
  });

  it("não tenta limitar antes de o painel ter medida (evita jogar no canto)", () => {
    const g = comGeometria(120, 80);
    expect(limitarNaViewport(g, 0, 0)).toBe(g);
  });
});
