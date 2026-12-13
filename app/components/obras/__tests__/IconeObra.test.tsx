import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { IconeObra } from "../IconeObra";

describe("IconeObra (T-212)", () => {
  it("decorativo por padrão; com title vira imagem nomeada", () => {
    const { container, rerender } = render(<IconeObra chave="oae" />);
    expect(container.querySelector("svg")).toHaveAttribute("aria-hidden", "true");
    expect(container.querySelectorAll("path").length).toBeGreaterThan(0);
    rerender(<IconeObra chave={null} title="Obra" />);
    expect(screen.getByRole("img", { name: "Obra" })).toBeInTheDocument();
  });
});
