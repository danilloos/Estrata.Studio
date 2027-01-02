import { describe, it, expect } from "vitest";
import { render } from "@testing-library/react";
import * as nav from "../index";

const ROTAS = [
  "/home", "/qualidade", "/mapas", "/minhas-tarefas", "/nc", "/nfe", "/lotes",
  "/saidas", "/ligantes", "/rap", "/densidades", "/fresagem", "/descarga", "/aplicacoes", "/producao",
  "/fichas", "/recebimento", "/amostras", "/etiquetas", "/ensaios", "/concreto", "/estudos", "/dimensionamento", "/jazidas",
  "/sondagens", "/pavimento", "/cadastro", "/cadastro/perfil", "/usinas", "/empreiteiras", "/caminhoes", "/fornecedores",
  "/laboratorios", "/equipamentos", "/contratos", "/admin","/admin/minha-empresa", "/admin/implantacao",
  "/admin/projetos", "/admin/lotes", "/admin/obras", "/admin/trechos", "/admin/superficies", "/admin/usuarios",
  "/admin/permissoes", "/admin/privacidade", "/admin/auditoria",
  "/admin/plano-controle", "/admin/pavimento-camadas",
  "/admin/sondagens/unidades", "/admin/sondagens/cota-malha",
  "/admin/clientes", "/admin/master-admins", "/admin/insumos",
];

describe("ícones do menu", () => {
  it("tem entrada para cada rota", () => {
    expect(ROTAS).toHaveLength(54);
    for (const r of ROTAS) expect(nav.NAV_ICON_BY_HREF[r], r).toBeTypeOf("function");
    expect(Object.keys(nav.NAV_ICON_BY_HREF).sort()).toEqual([...ROTAS].sort());
  });

  it("/contratos tem ícone próprio (DECISÃO-342/344), não o de notas fiscais", () => {
    expect(nav.ContratosIcon).toBeTypeOf("function");
    expect(nav.NAV_ICON_BY_HREF["/contratos"]).toBe(nav.ContratosIcon);
    expect(nav.ContratosIcon).not.toBe(nav.NotasFiscaisIcon);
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
    expect(svg!.querySelectorAll("[data-cheio]")).toHaveLength(1);
    for (const el of Array.from(svg!.querySelectorAll("*:not([data-cheio])"))) {
      const f = el.getAttribute("fill");
      expect(f === null || f === "none").toBe(true);
    }
  });

  it("repassa props ao svg", () => {
    const { container } = render(<nav.HomeIcon width={40} aria-hidden={undefined} />);
    expect(container.querySelector("svg")!.getAttribute("width")).toBe("40");
  });
});
