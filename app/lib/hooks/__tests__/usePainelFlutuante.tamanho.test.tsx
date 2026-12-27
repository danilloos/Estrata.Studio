import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, render, screen } from "@testing-library/react";
import { FormPanel } from "@/components/ui/FormPanel";

/**
 * Tamanho do cadastro flutuante: só vira preferência o que a pessoa puxou pelo canto.
 * O navegador, ao redimensionar, escreve `width`/`height` no `style`; abrir o painel ou
 * o conteúdo crescer não escreve nada ali.
 */
const CHAVE = "estrata_painel_teste";
let avisar: () => void;
let tamanho = { w: 880, h: 600 };

beforeEach(() => {
  vi.useFakeTimers();
  window.localStorage.clear();
  window.innerWidth = 1366;
  window.innerHeight = 800;
  tamanho = { w: 880, h: 600 };
  vi.stubGlobal(
    "ResizeObserver",
    class {
      constructor(cb: () => void) {
        avisar = cb;
      }
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockImplementation(() => tamanho.w);
  vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockImplementation(() => tamanho.h);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function abrir() {
  render(
    <FormPanel title="Teste" storageKey="teste" defaultOpen>
      <p>corpo</p>
    </FormPanel>,
  );
  const painel = screen.getByRole("dialog");
  act(() => avisar()); // o observador dispara uma vez ao começar a observar
  act(() => void vi.runAllTimers());
  return painel;
}

describe("tamanho do cadastro flutuante", () => {
  it("abrir sem mexer não grava tamanho nem oferece restaurar", () => {
    const painel = abrir();
    expect(window.localStorage.length).toBe(0);
    expect(painel.dataset.ajustado).toBe("false");
  });

  it("conteúdo que cresce não trava a altura do painel", () => {
    const painel = abrir();
    tamanho = { w: 880, h: 700 };
    act(() => avisar());
    act(() => void vi.runAllTimers());
    expect(window.localStorage.length).toBe(0);
    expect(painel.style.height).toBe("");
  });

  it("puxar o canto grava o tamanho e mantém o canto oposto parado", () => {
    const painel = abrir();
    painel.style.width = "780px";
    painel.style.height = "540px";
    tamanho = { w: 780, h: 540 };
    act(() => avisar());
    act(() => void vi.runAllTimers());
    // O painel é centrado: perder 100 px de largura exige andar 50 px para a esquerda.
    expect(JSON.parse(window.localStorage.getItem(CHAVE)!)).toEqual({ x: -50, y: -30, w: 780, h: 540 });
    expect(painel.style.translate).toBe("calc(-50% - 50px) calc(-50% - 30px)");
    expect(painel.dataset.ajustado).toBe("true");
  });
});
