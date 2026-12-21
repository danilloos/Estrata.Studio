import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { PerfilFiltros } from "../PerfilFiltros";

describe("PerfilFiltros", () => {
  it("o botão usa as classes que existem no CSS (btn btn-fill), não btn-primary", () => {
    render(<PerfilFiltros concessaoId="c" eixos={[]} eixoId="e" de={{ valor: 1 }} ate={{ valor: 2 }} />);
    const cls = screen.getByRole("button", { name: "Mostrar perfil" }).className;
    expect(cls).toContain("btn-fill");
    expect(cls).not.toContain("btn-primary");
  });
});
