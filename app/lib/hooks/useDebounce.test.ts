/**
 * Testes do hook useDebounce (T-40.B Phase 1).
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { renderHook, act } from "@testing-library/react";
import { useDebounce } from "./useDebounce";

describe("useDebounce", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  /** Helper — avança timer e flusha React updates. */
  function advance(ms: number) {
    act(() => {
      vi.advanceTimersByTime(ms);
    });
  }

  it("devolve o valor inicial imediatamente (sem delay no mount)", () => {
    const { result } = renderHook(() => useDebounce("initial", 1000));
    expect(result.current).toBe("initial");
  });

  it("não propaga mudança antes do delay expirar", () => {
    const { result, rerender } = renderHook(
      ({ value }) => useDebounce(value, 1000),
      { initialProps: { value: "first" } }
    );
    act(() => {
      rerender({ value: "second" });
    });
    // Antes do timer: ainda mostra first
    expect(result.current).toBe("first");
    // Avança 999ms — ainda não.
    advance(999);
    expect(result.current).toBe("first");
  });

  it("propaga mudança após delay completo", () => {
    const { result, rerender } = renderHook(
      ({ value }) => useDebounce(value, 1000),
      { initialProps: { value: "first" } }
    );
    act(() => {
      rerender({ value: "second" });
    });
    advance(1000);
    expect(result.current).toBe("second");
  });

  it("reset do timer a cada mudança (apenas última vence)", () => {
    const { result, rerender } = renderHook(
      ({ value }) => useDebounce(value, 1000),
      { initialProps: { value: "first" } }
    );
    act(() => {
      rerender({ value: "a" });
    });
    advance(500);
    act(() => {
      rerender({ value: "b" });
    });
    advance(500); // 1000 desde "a", mas só 500 desde "b"
    expect(result.current).toBe("first"); // ainda não
    advance(500); // 1000 desde "b"
    expect(result.current).toBe("b");
  });

  it("cancela timer pendente no unmount (não chama setState)", () => {
    const { result, rerender, unmount } = renderHook(
      ({ value }) => useDebounce(value, 1000),
      { initialProps: { value: "first" } }
    );
    act(() => {
      rerender({ value: "second" });
    });
    unmount();
    // Avançar timer não deve causar warning de setState em componente desmontado.
    advance(1000);
    expect(result.current).toBe("first"); // não atualizou
  });

  it("delayMs = 0 ainda espera 1 tick (setTimeout semantics)", () => {
    const { result, rerender } = renderHook(
      ({ value, delay }) => useDebounce(value, delay),
      { initialProps: { value: "first", delay: 0 } }
    );
    act(() => {
      rerender({ value: "second", delay: 0 });
    });
    // Antes do tick: ainda first
    expect(result.current).toBe("first");
    advance(0);
    expect(result.current).toBe("second");
  });

  it("mudar delayMs entre renders re-configura timer", () => {
    const { result, rerender } = renderHook(
      ({ value, delay }) => useDebounce(value, delay),
      { initialProps: { value: "first", delay: 1000 } }
    );
    act(() => {
      rerender({ value: "second", delay: 200 });
    });
    advance(200);
    expect(result.current).toBe("second");
  });

  it("funciona com valores numéricos", () => {
    const { result, rerender } = renderHook(
      ({ value }) => useDebounce(value, 500),
      { initialProps: { value: 0 } }
    );
    act(() => {
      rerender({ value: 42 });
    });
    advance(500);
    expect(result.current).toBe(42);
  });

  it("funciona com objetos (referência mudou)", () => {
    const obj1 = { a: 1 };
    const obj2 = { a: 2 };
    const { result, rerender } = renderHook(
      ({ value }) => useDebounce(value, 500),
      { initialProps: { value: obj1 } }
    );
    act(() => {
      rerender({ value: obj2 });
    });
    advance(500);
    expect(result.current).toBe(obj2);
  });

  it("value mantido se componente re-renderizar com mesmo value (sem timer novo)", () => {
    const { result, rerender } = renderHook(
      ({ value }) => useDebounce(value, 1000),
      { initialProps: { value: "x" } }
    );
    act(() => {
      rerender({ value: "x" });
    });
    act(() => {
      rerender({ value: "x" });
    });
    advance(1000);
    expect(result.current).toBe("x");
  });
});
