import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";
import { render } from "@testing-library/react";
import type { ComponentType, SVGProps } from "react";
import * as nav from "../nav";
import * as acao from "../acao";
import * as funcao from "../funcao";

type Icone = ComponentType<SVGProps<SVGSVGElement>>;

/** Ids do inventário (M01..M47) na ordem do menu, os novos no fim: rota de cada item. */
const M_ROTAS = [
  "/home", "/qualidade", "/mapas", "/minhas-tarefas", "/nc", "/nfe", "/lotes",
  "/saidas", "/rap", "/fresagem", "/descarga", "/aplicacoes", "/producao",
  "/fichas", "/ensaios", "/estudos", "/dimensionamento", "/jazidas",
  "/sondagens", "/cadastro", "/cadastro/perfil", "/usinas", "/empreiteiras",
  "/caminhoes", "/fornecedores", "/laboratorios", "/equipamentos",
  "/admin/clientes", "/admin/master-admins", "/admin/insumos", "/admin",
  "/admin/implantacao", "/admin/projetos", "/admin/lotes", "/admin/obras",
  "/admin/trechos", "/admin/superficies", "/admin/usuarios",
  "/admin/permissoes", "/admin/privacidade", "/admin/auditoria",
  "/admin/plano-controle", "/admin/pavimento-camadas",
  "/admin/sondagens/unidades", "/admin/sondagens/cota-malha",
  "/admin/minha-empresa", "/ligantes", "/densidades",
];
const pad = (n: number) => String(n).padStart(2, "0");
const M_IDS = M_ROTAS.map((_, i) => `M${pad(i + 1)}`);
const A_IDS = Array.from({ length: 27 }, (_, i) => `A${pad(i + 1)}`);
const F_IDS = Array.from({ length: 8 }, (_, i) => `F${pad(i + 1)}`);

/** Novo, Fechar, Voltar e Menu: sinal simples, sem parte registrada. */
const SEM_CHEIO = new Set(["A01", "A15", "A16", "A27"]);

const todos: Array<[string, Icone]> = [
  ...M_ROTAS.map((r, i): [string, Icone] => [M_IDS[i], nav.NAV_ICON_BY_HREF[r]]),
  ...A_IDS.map((id): [string, Icone] => [id, (acao.ACAO_ICON_BY_ID as Record<string, Icone>)[id]]),
  ...F_IDS.map((id): [string, Icone] => [id, (funcao.FUNCAO_ICON_BY_ID as Record<string, Icone>)[id]]),
];

describe("biblioteca de ícones", () => {
  it("o inventário tem 48 M, 27 A e 8 F", () => {
    expect(M_IDS).toHaveLength(48);
    expect(A_IDS).toHaveLength(27);
    expect(F_IDS).toHaveLength(8);
  });

  it.each(todos)("%s tem componente exportado", (_id, Icone) => {
    expect(Icone).toBeTypeOf("function");
  });

  it.each(todos)("%s segue o padrão da família", (_id, Icone) => {
    const { container } = render(<Icone />);
    const svg = container.querySelector("svg");
    expect(svg).not.toBeNull();
    expect(svg!.getAttribute("viewBox")).toBe("0 0 24 24");
    expect(svg!.getAttribute("stroke")).toBe("currentColor");
    expect(svg!.getAttribute("fill")).toBe("none");
    expect(svg!.getAttribute("stroke-width")).toBe("1.75");
    expect(svg!.getAttribute("aria-hidden")).toBe("true");
    expect(svg!.children.length).toBeGreaterThan(0);
    expect(svg!.getAttribute("stroke-linecap")).toBe("square");
    expect(svg!.getAttribute("stroke-linejoin")).toBe("miter");
    expect(svg!.querySelectorAll('[fill="currentColor"]')).toHaveLength(SEM_CHEIO.has(_id) ? 0 : 1);
    for (const el of Array.from(svg!.querySelectorAll("*:not([data-cheio])"))) {
      const f = el.getAttribute("fill");
      expect(f === null || f === "none").toBe(true);
      expect(el.getAttribute("stroke-width")).toBeNull();
      const s = el.getAttribute("stroke");
      expect(s === null || s === "currentColor").toBe(true);
    }
  });

  it("F01 e F07 são reusados pelo menu (M37 e M21), sem duplicar", () => {
    expect(nav.NAV_ICON_BY_HREF["/admin/superficies"]).toBe(funcao.SuperficieTopograficaIcon);
    expect(nav.NAV_ICON_BY_HREF["/cadastro/perfil"]).toBe(funcao.PerfilLongitudinalIcon);
  });

  it("Trechos, Superfícies e Cota da malha não dividem mais o mesmo ícone", () => {
    const t = nav.NAV_ICON_BY_HREF["/admin/trechos"];
    const s = nav.NAV_ICON_BY_HREF["/admin/superficies"];
    const c = nav.NAV_ICON_BY_HREF["/admin/sondagens/cota-malha"];
    expect(new Set([t, s, c]).size).toBe(3);
    expect(nav.NAV_ICON_BY_HREF["/cadastro/perfil"]).not.toBe(nav.NAV_ICON_BY_HREF["/qualidade"]);
  });

  it("nenhum arquivo de ícone tem cor fixa em hexadecimal", () => {
    const base = resolve(__dirname, "..");
    for (const pasta of ["nav", "acao", "funcao"]) {
      for (const f of readdirSync(resolve(base, pasta)).filter((n) => n.endsWith(".tsx"))) {
        const src = readFileSync(resolve(base, pasta, f), "utf8");
        expect(/#[0-9a-fA-F]{3,8}\b/.test(src), `${pasta}/${f}`).toBe(false);
        expect(/rgb\(|hsl\(/i.test(src), `${pasta}/${f}`).toBe(false);
      }
    }
  });

  it("a base fixa o traço em 1,75 e nenhum ícone o sobrescreve", () => {
    const base = resolve(__dirname, "..");
    for (const pasta of ["nav", "acao", "funcao"]) {
      for (const f of readdirSync(resolve(base, pasta)).filter((n) => n.endsWith("Icon.tsx"))) {
        const src = readFileSync(resolve(base, pasta, f), "utf8");
        expect(/strokeWidth|stroke-width/.test(src), `${pasta}/${f}`).toBe(false);
      }
    }
    expect(readFileSync(resolve(base, "nav/NavIconBase.tsx"), "utf8")).toContain("strokeWidth={1.75}");
  });

  it("cada ícone tem desenho só dele", () => {
    const vistos = new Map<string, string>();
    for (const [id, Icone] of todos) {
      if (id === "M21" || id === "M37") continue; // reuso de F07 e F01
      const html = render(<Icone />).container.innerHTML;
      expect(vistos.get(html), `${id} igual a ${vistos.get(html)}`).toBeUndefined();
      vistos.set(html, id);
    }
  });
});
