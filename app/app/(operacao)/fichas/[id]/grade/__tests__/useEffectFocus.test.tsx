/**
 * T-248 (a): o foco automático da 1ª célula, ao abrir a ficha, não pode rolar o contêiner (uma tabela
 * larga abria rolada para a direita e escondia a coluna de rótulos). Depois, ao navegar pelo teclado,
 * o foco continua rolando até a célula.
 */
import { describe, it, expect, vi, afterEach } from "vitest";
import { renderHook } from "@testing-library/react";
import { useEffectFocus } from "../_helpers";

afterEach(() => vi.restoreAllMocks());

function setup(isCurrent: boolean) {
  const input = document.createElement("input");
  document.body.appendChild(input);
  const foco = vi.spyOn(input, "focus");
  const ref = { current: input as HTMLInputElement | HTMLSelectElement | null };
  const hook = renderHook(({ cur, edit }) => useEffectFocus(ref, cur, edit), { initialProps: { cur: isCurrent, edit: false } });
  return { foco, hook };
}

describe("useEffectFocus", () => {
  it("na montagem, foca sem rolar", () => {
    const { foco } = setup(true);
    expect(foco).toHaveBeenCalledTimes(1);
    expect(foco).toHaveBeenCalledWith({ preventScroll: true });
  });

  it("ao virar a célula atual depois (teclado), foca e rola até ela", () => {
    const { foco, hook } = setup(false);
    expect(foco).not.toHaveBeenCalled();
    hook.rerender({ cur: true, edit: false });
    expect(foco).toHaveBeenCalledTimes(1);
    expect(foco).toHaveBeenCalledWith();
  });

  it("célula que não é a atual não recebe foco", () => {
    const { foco } = setup(false);
    expect(foco).not.toHaveBeenCalled();
  });
});
