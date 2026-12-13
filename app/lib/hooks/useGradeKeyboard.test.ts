/**
 * Testes do hook useGradeKeyboard (T-40.B Phase 1).
 *
 * Cobre roving tabindex 1D:
 *   - Estado inicial (current=0, isEditing=false)
 *   - Tab/Shift+Tab move entre cells
 *   - Enter alterna edit mode (e move ao confirmar)
 *   - ArrowUp/Down navega sem editar
 *   - F2 entra em edit mode
 *   - Escape cancela edit mode
 *   - Ctrl+Home/End vai para primeira/última cell
 *   - Clamping nas bordas (não passa de 0 ou rowCount-1)
 */
import { describe, it, expect, vi } from "vitest";
import { renderHook, act } from "@testing-library/react";
import { useGradeKeyboard } from "./useGradeKeyboard";

function makeEvent(key: string, opts: KeyboardEventInit = {}): React.KeyboardEvent<HTMLElement> {
  return {
    key,
    shiftKey: opts.shiftKey ?? false,
    ctrlKey: opts.ctrlKey ?? false,
    preventDefault: vi.fn(),
    stopPropagation: vi.fn(),
  } as unknown as React.KeyboardEvent<HTMLElement>;
}

describe("useGradeKeyboard", () => {
  it("estado inicial: current=0, isEditing=false", () => {
    const { result } = renderHook(() =>
      useGradeKeyboard({ rowCount: 5 })
    );
    expect(result.current.current).toBe(0);
    expect(result.current.isEditing).toBe(false);
  });

  it("respeita initial custom", () => {
    const { result } = renderHook(() =>
      useGradeKeyboard({ rowCount: 5, initial: 3 })
    );
    expect(result.current.current).toBe(3);
  });

  it("Tab move para próxima cell", () => {
    const { result } = renderHook(() =>
      useGradeKeyboard({ rowCount: 5 })
    );
    act(() => {
      result.current.handleKeyDown(makeEvent("Tab"));
    });
    expect(result.current.current).toBe(1);
    expect(result.current.isEditing).toBe(false);
  });

  it("Shift+Tab move para cell anterior", () => {
    const { result } = renderHook(() =>
      useGradeKeyboard({ rowCount: 5, initial: 3 })
    );
    act(() => {
      result.current.handleKeyDown(makeEvent("Tab", { shiftKey: true }));
    });
    expect(result.current.current).toBe(2);
  });

  it("Shift+Tab na primeira cell clamp em 0", () => {
    const { result } = renderHook(() =>
      useGradeKeyboard({ rowCount: 5 })
    );
    act(() => {
      result.current.handleKeyDown(makeEvent("Tab", { shiftKey: true }));
    });
    expect(result.current.current).toBe(0);
  });

  it("Tab na última cell clamp em rowCount-1", () => {
    const { result } = renderHook(() =>
      useGradeKeyboard({ rowCount: 5, initial: 4 })
    );
    act(() => {
      result.current.handleKeyDown(makeEvent("Tab"));
    });
    expect(result.current.current).toBe(4);
  });

  it("Enter entra em edit mode (sem mover)", () => {
    const { result } = renderHook(() =>
      useGradeKeyboard({ rowCount: 5 })
    );
    act(() => {
      result.current.handleKeyDown(makeEvent("Enter"));
    });
    expect(result.current.isEditing).toBe(true);
    expect(result.current.current).toBe(0);
  });

  it("Enter em edit mode confirma + move para baixo", () => {
    const { result } = renderHook(() =>
      useGradeKeyboard({ rowCount: 5, initial: 2 })
    );
    act(() => {
      result.current.startEditing();
    });
    act(() => {
      result.current.handleKeyDown(makeEvent("Enter"));
    });
    expect(result.current.isEditing).toBe(false);
    expect(result.current.current).toBe(3);
  });

  it("Shift+Enter em edit mode confirma + move para cima", () => {
    const { result } = renderHook(() =>
      useGradeKeyboard({ rowCount: 5, initial: 2 })
    );
    act(() => {
      result.current.startEditing();
    });
    act(() => {
      result.current.handleKeyDown(makeEvent("Enter", { shiftKey: true }));
    });
    expect(result.current.isEditing).toBe(false);
    expect(result.current.current).toBe(1);
  });

  it("ArrowDown move para próxima cell sem editar", () => {
    const { result } = renderHook(() =>
      useGradeKeyboard({ rowCount: 5, initial: 1 })
    );
    act(() => {
      result.current.handleKeyDown(makeEvent("ArrowDown"));
    });
    expect(result.current.current).toBe(2);
    expect(result.current.isEditing).toBe(false);
  });

  it("ArrowUp move para cell anterior sem editar", () => {
    const { result } = renderHook(() =>
      useGradeKeyboard({ rowCount: 5, initial: 2 })
    );
    act(() => {
      result.current.handleKeyDown(makeEvent("ArrowUp"));
    });
    expect(result.current.current).toBe(1);
  });

  it("F2 entra em edit mode", () => {
    const { result } = renderHook(() =>
      useGradeKeyboard({ rowCount: 5, initial: 2 })
    );
    act(() => {
      result.current.handleKeyDown(makeEvent("F2"));
    });
    expect(result.current.isEditing).toBe(true);
    expect(result.current.current).toBe(2);
  });

  it("Escape sai do edit mode sem mover", () => {
    const { result } = renderHook(() =>
      useGradeKeyboard({ rowCount: 5, initial: 2 })
    );
    act(() => {
      result.current.startEditing();
    });
    act(() => {
      result.current.handleKeyDown(makeEvent("Escape"));
    });
    expect(result.current.isEditing).toBe(false);
    expect(result.current.current).toBe(2);
  });

  it("Escape fora de edit mode é no-op (não preventDefault)", () => {
    const { result } = renderHook(() =>
      useGradeKeyboard({ rowCount: 5 })
    );
    const evt = makeEvent("Escape");
    act(() => {
      result.current.handleKeyDown(evt);
    });
    expect((evt.preventDefault as ReturnType<typeof vi.fn>).mock.calls.length).toBe(0);
    expect(result.current.isEditing).toBe(false);
  });

  it("Ctrl+Home vai para primeira cell", () => {
    const { result } = renderHook(() =>
      useGradeKeyboard({ rowCount: 5, initial: 3 })
    );
    act(() => {
      result.current.handleKeyDown(makeEvent("Home", { ctrlKey: true }));
    });
    expect(result.current.current).toBe(0);
  });

  it("Ctrl+End vai para última cell", () => {
    const { result } = renderHook(() =>
      useGradeKeyboard({ rowCount: 5, initial: 1 })
    );
    act(() => {
      result.current.handleKeyDown(makeEvent("End", { ctrlKey: true }));
    });
    expect(result.current.current).toBe(4);
  });

  it("setCurrent atualiza direto (click handler externo)", () => {
    const { result } = renderHook(() =>
      useGradeKeyboard({ rowCount: 5 })
    );
    act(() => {
      result.current.setCurrent(3);
    });
    expect(result.current.current).toBe(3);
  });

  it("startEditing / stopEditing funcionam manualmente", () => {
    const { result } = renderHook(() =>
      useGradeKeyboard({ rowCount: 5 })
    );
    act(() => {
      result.current.startEditing();
    });
    expect(result.current.isEditing).toBe(true);
    act(() => {
      result.current.stopEditing();
    });
    expect(result.current.isEditing).toBe(false);
  });

  it("tecla desconhecida é ignorada (não move nem edita)", () => {
    const { result } = renderHook(() =>
      useGradeKeyboard({ rowCount: 5, initial: 2 })
    );
    act(() => {
      result.current.handleKeyDown(makeEvent("a"));
    });
    expect(result.current.current).toBe(2);
    expect(result.current.isEditing).toBe(false);
  });

  it("Tab além da última cell quando editando — para edit mode", () => {
    const { result } = renderHook(() =>
      useGradeKeyboard({ rowCount: 3, initial: 2 })
    );
    act(() => {
      result.current.startEditing();
    });
    act(() => {
      result.current.handleKeyDown(makeEvent("Tab"));
    });
    expect(result.current.isEditing).toBe(false);
    expect(result.current.current).toBe(2); // clamp
  });
});
