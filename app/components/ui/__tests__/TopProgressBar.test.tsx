import { describe, it, expect, afterEach } from "vitest";
import { act, render, screen } from "@testing-library/react";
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

  it("só aparece depois de 0,4 s e o zebrado para de correr quando a tela chega", () => {
    render(<TopProgressBar />);
    const el = screen.getByTestId("top-progress-bar");
    expect(el).toHaveClass("opacity-0");
    act(() => routeProgressStart());
    expect(el).toHaveClass("zebrado-anda", "opacity-100", "delay-[400ms]");
    act(() => routeProgressFinish());
    expect(el).toHaveClass("opacity-0");
    expect(el).not.toHaveClass("zebrado-anda");
  });

  it("volta pra data-active=false ao terminar", () => {
    render(<TopProgressBar />);
    act(() => routeProgressStart());
    act(() => routeProgressFinish());
    expect(screen.getByTestId("top-progress-bar")).toHaveAttribute("data-active", "false");
  });
});
