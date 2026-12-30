import { describe, it, expect } from "vitest";
import { render } from "@testing-library/react";
import { FotoCaminhaoInput } from "../FotoCaminhaoInput";

describe("FotoCaminhaoInput", () => {
  // Tailwind 4: `space-y-*` põe margem embaixo de todo filho menos o último; com o
  // <input class="sr-only"> (absoluto) por último, o rótulo ganhava 8 px a mais.
  it("espaça por gap, não por space-y (o último filho é um input sr-only)", () => {
    const { container } = render(
      <FotoCaminhaoInput angulo="frontal" file={null} onChange={() => {}} />
    );
    const raiz = container.firstElementChild as HTMLElement;
    expect(raiz.className).not.toMatch(/space-y/);
    expect(raiz.className).toMatch(/\bflex\b/);
    expect(raiz.className).toMatch(/\bflex-col\b/);
    expect(raiz.className).toMatch(/\bgap-2\b/);
  });
});
