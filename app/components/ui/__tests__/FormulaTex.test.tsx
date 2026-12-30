import { describe, it, expect } from "vitest";
import { render, waitFor } from "@testing-library/react";
import { FormulaTex } from "../FormulaTex";

describe("FormulaTex", () => {
  it("mostra o texto da fórmula enquanto o KaTeX carrega e depois a fórmula composta", async () => {
    const { container } = render(<FormulaTex tex="x^2 + y" />);
    // Antes do KaTeX chegar o lugar não fica vazio.
    expect(container.textContent).toContain("x^2 + y");
    await waitFor(() => expect(container.querySelector(".katex")).not.toBeNull());
  });
});
