import { describe, it, expect, afterEach } from "vitest";
import { renderHook, act } from "@testing-library/react";
import { useOnline } from "../useOnline";

/** 5b (SEC-2): um só hook de conexão para a fila, o formulário de saída e o ticket offline. */
function setOnline(v: boolean) {
  Object.defineProperty(navigator, "onLine", { configurable: true, get: () => v });
}
afterEach(() => setOnline(true));

describe("useOnline", () => {
  it("lê navigator.onLine ao montar e segue os eventos online/offline", () => {
    setOnline(false);
    const { result } = renderHook(() => useOnline());
    expect(result.current).toBe(false);
    act(() => {
      window.dispatchEvent(new Event("online"));
    });
    expect(result.current).toBe(true);
    act(() => {
      window.dispatchEvent(new Event("offline"));
    });
    expect(result.current).toBe(false);
  });
});
