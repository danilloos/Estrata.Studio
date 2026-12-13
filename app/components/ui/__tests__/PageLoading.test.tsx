import { describe, it, expect, afterEach } from "vitest";
import { act, render, screen } from "@testing-library/react";
import { PageLoading } from "../PageLoading";
import { routeProgressFinish, useRouteProgress } from "@/lib/hooks/useRouteProgress";
import { renderHook } from "@testing-library/react";

afterEach(() => {
  act(() => routeProgressFinish());
});

describe("PageLoading", () => {
  it("default archetype é listagem", () => {
    render(<PageLoading />);
    expect(screen.getByTestId("page-loading")).toHaveAttribute("data-archetype", "listagem");
  });

  it("aceita os 5 arquétipos", () => {
    const archetypes = ["listagem", "detalhe", "dashboard", "grade", "mapa"] as const;
    for (const archetype of archetypes) {
      const { unmount } = render(<PageLoading archetype={archetype} />);
      expect(screen.getByTestId("page-loading")).toHaveAttribute("data-archetype", archetype);
      unmount();
    }
  });

  it("liga o sinal de progresso ao montar, desliga ao desmontar", () => {
    const progress = renderHook(() => useRouteProgress());
    expect(progress.result.current).toBe(false);

    const { unmount } = render(<PageLoading />);
    expect(progress.result.current).toBe(true);

    unmount();
    expect(progress.result.current).toBe(false);
  });
});
