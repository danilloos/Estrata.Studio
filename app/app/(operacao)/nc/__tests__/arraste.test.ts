import { afterEach, describe, expect, it, vi } from "vitest";
import { animacaoDeQueda, avisosDoArraste, criarVelocimetro, irParaColunaVizinha } from "../arraste";

afterEach(() => vi.unstubAllGlobals());

describe("animacaoDeQueda", () => {
  const pontos = (v: number) => {
    vi.stubGlobal("CSS", { supports: () => true });
    return animacaoDeQueda(false, v)!.easing!.replace(/linear\(|\)/g, "").split(", ").map(Number);
  };
  it("movimento reduzido: o cartão troca de lugar sem deslizar", () => {
    expect(animacaoDeQueda(true, 2000)).toBeNull();
  });
  it("solto devagar pousa sem passar do ponto; arremessado passa um pouco", () => {
    const calma = pontos(100);
    expect(calma[0]).toBe(0);
    expect(calma.at(-1)).toBe(1);
    expect(Math.max(...calma)).toBe(1);
    const arremesso = Math.max(...pontos(1500));
    expect(arremesso).toBeGreaterThan(1);
    expect(arremesso).toBeLessThan(1.05);
  });
  it("navegador sem linear() usa a curva simples", () => {
    vi.stubGlobal("CSS", { supports: () => false });
    expect(animacaoDeQueda(false, 0)?.easing).toMatch(/^cubic-bezier/);
  });
});

describe("criarVelocimetro", () => {
  it("mede a velocidade no fim do gesto e zera se o dedo parou antes de soltar", () => {
    let t = 0;
    const v = criarVelocimetro(() => t);
    v.anotar(0, 0);
    t = 10;
    v.anotar(20, 0);
    expect(v.aoSoltar()).toBe(2000);
    expect(v.aoSoltar()).toBe(0);
    v.anotar(0, 0);
    t = 20;
    v.anotar(20, 0);
    t = 200;
    expect(v.aoSoltar()).toBe(0);
  });
});

describe("teclado", () => {
  const coluna = (id: string, left: number) => [id, { left, top: 100, width: 200 }] as const;
  const rects = new Map([coluna("aberta", 0), coluna("disposicao", 220), coluna("analise_causa", 440)]);
  const ir = (code: string) =>
    irParaColunaVizinha({ code, preventDefault: () => {} } as KeyboardEvent, {
      currentCoordinates: { x: 230, y: 150 },
      context: {
        collisionRect: { left: 230, top: 150, width: 180 },
        droppableContainers: { getEnabled: () => [...rects.keys()].map((id) => ({ id })) },
        droppableRects: rects,
      },
    } as unknown as Parameters<typeof irParaColunaVizinha>[1]);

  it("setas levam à coluna vizinha; outra tecla não move", () => {
    expect(ir("ArrowRight")).toEqual({ x: 448, y: 108 });
    expect(ir("ArrowLeft")).toEqual({ x: 8, y: 108 });
    expect(ir("ArrowDown")).toBeUndefined();
  });
  it("o leitor de tela ouve o número da NC e o nome da coluna", () => {
    const a = avisosDoArraste(() => "NC-2026-0001");
    const evento = { active: { id: "a" }, over: { id: "disposicao|o1" } } as unknown as Parameters<typeof a.onDragEnd>[0];
    expect(a.onDragEnd(evento)).toBe("NC-2026-0001 solta na coluna Disposição.");
    expect(a.onDragEnd({ ...evento, over: null })).toBe("NC-2026-0001 solta fora das colunas.");
  });
});
