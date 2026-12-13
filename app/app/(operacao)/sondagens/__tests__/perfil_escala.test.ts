import { describe, it, expect } from "vitest";
import { criarEscala, dominioDoPerfil, passoBonito, ticks, rotuloCota } from "../perfil/escala";

describe("passoBonito / ticks", () => {
  it("escolhe 1·2·5 × 10^k que cubra o intervalo bruto", () => {
    expect(passoBonito(10, 5)).toBe(2);
    expect(passoBonito(10, 10)).toBe(1);
    expect(passoBonito(0.9, 4)).toBe(0.5);
    expect(passoBonito(3.7, 6)).toBe(1);
  });

  it("ticks múltiplos do passo dentro do intervalo, sem ruído de ponto flutuante", () => {
    expect(ticks(56.25, 56.9, 0.1)).toEqual([56.3, 56.4, 56.5, 56.6, 56.7, 56.8, 56.9]);
    expect(ticks(231.4, 252.2, 5)).toEqual([235, 240, 245, 250]);
  });
});

describe("dominioDoPerfil", () => {
  it("cobre do topo mais alto ao fundo mais baixo, com folga", () => {
    const d = dominioDoPerfil([
      { km: 56, topo: 250, profFinal: 10 },
      { km: 56.4, topo: 245, profFinal: 20 },
    ]);
    expect(d.kmMin).toBeLessThan(56);
    expect(d.kmMax).toBeGreaterThan(56.4);
    expect(d.yMax).toBeGreaterThan(250);
    expect(d.yMin).toBeLessThan(225);
  });

  it("um furo só ainda dá uma janela horizontal finita", () => {
    const d = dominioDoPerfil([{ km: 56.3, topo: 0, profFinal: 8 }]);
    expect(d.kmMax - d.kmMin).toBeGreaterThan(0);
    expect(Number.isFinite(d.yMin)).toBe(true);
  });
});

describe("criarEscala", () => {
  const dom = { kmMin: 56, kmMax: 57, yMin: 220, yMax: 260 };

  it("km cresce para a direita e cota cresce para cima", () => {
    const e = criarEscala(dom, { exagero: 10, origem: { x: 60, y: 40 } });
    expect(e.x(56)).toBeCloseTo(60);
    expect(e.x(57)).toBeGreaterThan(e.x(56));
    expect(e.y(260)).toBeCloseTo(40);
    expect(e.y(220)).toBeGreaterThan(e.y(260));
  });

  it("o exagero vertical é exato: px por metro vertical = EV × px por metro horizontal", () => {
    for (const exagero of [1, 10, 50]) {
      const e = criarEscala(dom, { exagero, origem: { x: 0, y: 0 } });
      const h = (e.x(57) - e.x(56)) / 1000;
      const v = (e.y(220) - e.y(260)) / 40;
      expect(v / h).toBeCloseTo(exagero, 6);
    }
  });

  it("trecho longo e raso alarga o desenho até a altura mínima legível", () => {
    const e = criarEscala({ kmMin: 50, kmMax: 55, yMin: 240, yMax: 250 }, { exagero: 10, origem: { x: 0, y: 0 } });
    expect(e.altura).toBeGreaterThanOrEqual(220 - 1e-6);
    expect(e.largura).toBeGreaterThan(1040);
  });

  it("par de furos próximos e fundos estreita o desenho em vez de passar da altura máxima", () => {
    const e = criarEscala({ kmMin: 56, kmMax: 56.3, yMin: 220, yMax: 260 }, { exagero: 10, origem: { x: 0, y: 0 } });
    expect(e.altura).toBeLessThanOrEqual(640 + 1e-6);
    expect(e.largura).toBeLessThan(1040);
  });

  it("gera ticks de km e de cota dentro do domínio", () => {
    const e = criarEscala(dom, { exagero: 10, origem: { x: 0, y: 0 } });
    expect(e.ticksKm.length).toBeGreaterThan(2);
    expect(e.ticksKm.every((k) => k >= 56 && k <= 57)).toBe(true);
    expect(e.ticksY.every((v) => v >= 220 && v <= 260)).toBe(true);
  });
});

describe("rotuloCota", () => {
  it("cota em metros pt-BR; no modo profundidade mostra a profundidade positiva", () => {
    expect(rotuloCota(250, "cota", 1)).toBe("250");
    expect(rotuloCota(247.5, "cota", 0.5)).toBe("247,5");
    expect(rotuloCota(-4, "profundidade", 2)).toBe("4");
  });
});

describe("criarEscala — limites", () => {
  it("largura mínima prevalece sobre a altura máxima (o quadro rola na vertical)", () => {
    const e = criarEscala({ kmMin: 56, kmMax: 56.1, yMin: 200, yMax: 260 }, { exagero: 10, origem: { x: 0, y: 0 } });
    expect(e.largura).toBeCloseTo(360);
    expect(e.altura).toBeGreaterThan(640);
  });
});
