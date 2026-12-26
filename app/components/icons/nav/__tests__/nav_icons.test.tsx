import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { render } from "@testing-library/react";
import * as nav from "../index";

const ROTAS = [
  "/home", "/qualidade", "/mapas", "/minhas-tarefas", "/nc", "/nfe", "/lotes",
  "/saidas", "/rap", "/fresagem", "/descarga", "/aplicacoes", "/producao",
  "/fichas", "/ensaios", "/concreto", "/estudos", "/dimensionamento", "/jazidas",
  "/sondagens", "/cadastro", "/cadastro/perfil", "/usinas", "/empreiteiras", "/caminhoes", "/fornecedores",
  "/laboratorios", "/equipamentos", "/admin", "/admin/implantacao",
  "/admin/projetos", "/admin/lotes", "/admin/obras", "/admin/trechos", "/admin/superficies", "/admin/usuarios",
  "/admin/permissoes", "/admin/privacidade", "/admin/auditoria",
  "/admin/plano-controle", "/admin/pavimento-camadas",
  "/admin/sondagens/unidades", "/admin/sondagens/cota-malha",
  "/admin/clientes", "/admin/master-admins", "/admin/insumos",
];

describe("ícones do menu", () => {
  it("tem entrada para cada rota", () => {
    expect(ROTAS).toHaveLength(46);
    for (const r of ROTAS) expect(nav.NAV_ICON_BY_HREF[r], r).toBeTypeOf("function");
    expect(Object.keys(nav.NAV_ICON_BY_HREF).sort()).toEqual([...ROTAS].sort());
  });

  it.each(ROTAS)("%s renderiza svg no padrão da família", (rota) => {
    const Icon = nav.NAV_ICON_BY_HREF[rota];
    const { container } = render(<Icon />);
    const svg = container.querySelector("svg");
    expect(svg).not.toBeNull();
    expect(svg!.getAttribute("viewBox")).toBe("0 0 24 24");
    expect(svg!.getAttribute("fill")).toBe("none");
    expect(svg!.getAttribute("stroke")).toBe("currentColor");
    expect(svg!.getAttribute("stroke-width")).toBe("1.75");
    expect(svg!.getAttribute("aria-hidden")).toBe("true");
    expect(svg!.children.length).toBeGreaterThan(0);
    for (const el of Array.from(svg!.querySelectorAll("*"))) {
      const f = el.getAttribute("fill");
      expect(f === null || f === "none").toBe(true);
    }
  });

  it("todo ícone listado em LICENSE-lucide.md existe", () => {
    const md = readFileSync(resolve(__dirname, "../LICENSE-lucide.md"), "utf8");
    const nomes = Array.from(md.matchAll(/^- `(\w+Icon)`/gm)).map((m) => m[1]);
    expect(nomes.length).toBeGreaterThanOrEqual(25);
    const exports = nav as unknown as Record<string, unknown>;
    for (const n of nomes) expect(exports[n], n).toBeTypeOf("function");
    expect(md).toContain("ISC License");
  });

  it("DescargaIcon (redesenhado, M11) mostra a seta caindo sobre uma pilha, desenho próprio", () => {
    const { container } = render(<nav.DescargaIcon />);
    const ds = Array.from(container.querySelectorAll("path")).map((p) => p.getAttribute("d"));
    expect(ds).toEqual(["M12 3v7", "m9 7 3 3 3-3", "M5 21l4.5-6.5a3 3 0 0 1 5 0L19 21", "M3 21h18"]);
    expect(container.querySelector("circle")).toBeNull();
    const md = readFileSync(resolve(__dirname, "../LICENSE-lucide.md"), "utf8");
    expect(md).not.toContain("`DescargaIcon`");
  });

  it("repassa props ao svg", () => {
    const { container } = render(<nav.HomeIcon width={40} aria-hidden={undefined} />);
    expect(container.querySelector("svg")!.getAttribute("width")).toBe("40");
  });
});
