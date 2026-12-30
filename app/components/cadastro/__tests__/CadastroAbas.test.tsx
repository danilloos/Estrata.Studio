import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { render, screen } from "@testing-library/react";
import { NAV_GROUP_LABEL, NAV_ITEMS } from "@/lib/nav";
import { CadastroAbas } from "../CadastroAbas";

const C = "11111111-1111-1111-1111-111111111111";
const RAIZ = resolve(__dirname, "../../..");

describe("CadastroAbas", () => {
  it("a aba Obras de arte leva a /cadastro/obras-de-arte, com a concessão na URL", () => {
    render(<CadastroAbas ativa="obras" concessaoId={C} />);
    const aba = screen.getByRole("link", { name: "Obras de arte" });
    expect(aba).toHaveAttribute("href", `/cadastro/obras-de-arte?concessao=${C}`);
    expect(aba).toHaveAttribute("aria-current", "page");
    expect(screen.getByRole("link", { name: "Eixos" })).not.toHaveAttribute("aria-current");
  });

  it("duas abas, Eixos e Perfil da rodovia, com a ativa marcada", () => {
    render(<CadastroAbas ativa="perfil" concessaoId={C} />);
    const nav = screen.getByRole("navigation", { name: "Cadastro rodoviário" });
    expect(nav).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Perfil da rodovia" })).toHaveAttribute("aria-current", "page");
    expect(screen.getByRole("link", { name: "Eixos" })).not.toHaveAttribute("aria-current");
    expect(screen.getByRole("link", { name: "Eixos" })).toHaveAttribute("href", `/cadastro?concessao=${C}`);
  });

  it("sem concessão escolhida os links ficam sem parâmetro", () => {
    render(<CadastroAbas ativa="eixos" />);
    expect(screen.getByRole("link", { name: "Eixos" })).toHaveAttribute("href", "/cadastro");
    expect(screen.getByRole("link", { name: "Eixos" })).toHaveAttribute("aria-current", "page");
    expect(screen.getByRole("link", { name: "Perfil da rodovia" })).toHaveAttribute("href", "/cadastro/perfil");
  });

  it("a aba e o item do menu apontam para a mesma tela, que é um componente só", () => {
    render(<CadastroAbas ativa="eixos" />);
    const item = NAV_ITEMS.find((i) => i.label === "Perfil da rodovia");
    expect(item).toBeDefined();
    expect(NAV_GROUP_LABEL[item!.group]).toBe(NAV_GROUP_LABEL[NAV_ITEMS.find((i) => i.href === "/cadastro")!.group]);
    expect(screen.getByRole("link", { name: "Perfil da rodovia" }).getAttribute("href")).toBe(item!.href);
    const pagina = readFileSync(resolve(RAIZ, "app/(concessao)/cadastro/perfil/page.tsx"), "utf8");
    expect(pagina).toContain("PerfilRodovia");
  });

  it("as duas páginas do cadastro usam as abas", () => {
    for (const arquivo of ["app/(concessao)/cadastro/page.tsx", "app/(concessao)/cadastro/perfil/page.tsx"]) {
      expect(readFileSync(resolve(RAIZ, arquivo), "utf8")).toContain("CadastroAbas");
    }
  });
});
