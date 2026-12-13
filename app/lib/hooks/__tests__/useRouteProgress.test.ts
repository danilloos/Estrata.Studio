import { afterEach, describe, expect, it } from "vitest";
import { renderHook, act } from "@testing-library/react";
import {
  routeProgressFinish,
  routeProgressStart,
  useRouteProgress,
} from "../useRouteProgress";

afterEach(() => {
  act(() => routeProgressFinish());
});

describe("useRouteProgress", () => {
  it("estado inicial é idle", () => {
    const { result } = renderHook(() => useRouteProgress());
    expect(result.current).toBe(false);
  });

  it("start() liga o sinal", () => {
    const { result } = renderHook(() => useRouteProgress());
    act(() => routeProgressStart());
    expect(result.current).toBe(true);
  });

  it("finish() volta ao idle", () => {
    const { result } = renderHook(() => useRouteProgress());
    act(() => routeProgressStart());
    act(() => routeProgressFinish());
    expect(result.current).toBe(false);
  });

  it("múltiplos hooks compartilham o mesmo estado (pub-sub)", () => {
    const a = renderHook(() => useRouteProgress());
    const b = renderHook(() => useRouteProgress());
    act(() => routeProgressStart());
    expect(a.result.current).toBe(true);
    expect(b.result.current).toBe(true);
  });
});
