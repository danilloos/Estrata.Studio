import { describe, it, expect, afterEach } from "vitest";
import { act, render, screen, waitFor } from "@testing-library/react";
import { TopProgressBar } from "../TopProgressBar";
import { routeProgressFinish, routeProgressStart } from "@/lib/hooks/useRouteProgress";

afterEach(() => {
  act(() => routeProgressFinish());
});

describe("TopProgressBar", () => {
  it("data-active=false em idle", () => {
    render(<TopProgressBar />);
    expect(screen.getByTestId("top-progress-bar")).toHaveAttribute("data-active", "false");
  });

  it("data-active=true durante navegação", () => {
    render(<TopProgressBar />);
    act(() => routeProgressStart());
    expect(screen.getByTestId("top-progress-bar")).toHaveAttribute("data-active", "true");
  });

  it("cresce (largura > 0) enquanto carrega", async () => {
    render(<TopProgressBar />);
    act(() => routeProgressStart());
    await waitFor(() => {
      const el = screen.getByTestId("top-progress-bar");
      expect(el.style.width).not.toBe("0%");
    });
  });

  it("volta pra data-active=false ao terminar", () => {
    render(<TopProgressBar />);
    act(() => routeProgressStart());
    act(() => routeProgressFinish());
    expect(screen.getByTestId("top-progress-bar")).toHaveAttribute("data-active", "false");
  });
});
