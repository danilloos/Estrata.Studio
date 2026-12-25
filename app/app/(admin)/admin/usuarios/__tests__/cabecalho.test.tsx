import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";

vi.mock("@/lib/admin/queries", () => ({ listProjetos: async () => [], listUsuarios: async () => [] }));
vi.mock("@/lib/notifications/enviar", () => ({ emailConfigurado: () => true }));
vi.mock("../UsuariosTable", () => ({ UsuariosTable: () => null }));
vi.mock("../ConvidarUsuarioPanel", () => ({ ConvidarUsuarioPanel: () => <button type="button">+ Convidar usuário</button> }));

import AdminUsuariosPage from "../page";

describe("/admin/usuarios: cabeçalho no celular", () => {
  it("o botão Convidar usuário fica abaixo do título no celular e ao lado no computador", async () => {
    render(await AdminUsuariosPage());
    const cabecalho = screen.getByRole("heading", { level: 1 }).closest("header") as HTMLElement;
    expect(cabecalho.className).toContain("flex-col");
    expect(cabecalho.className).toContain("sm:flex-row");
    expect(cabecalho.className).toContain("sm:justify-between");
    // O botão está no mesmo cabeçalho, depois do bloco do título.
    const botao = screen.getByRole("button", { name: /convidar usuário/i });
    expect(cabecalho.contains(botao)).toBe(true);
    expect(cabecalho.firstElementChild?.contains(botao)).toBe(false);
  });
});
