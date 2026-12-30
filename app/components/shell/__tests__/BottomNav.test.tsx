import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import { menuDoPapel } from "@/lib/nav";

const mockPathname = vi.fn<() => string>();
vi.mock("next/navigation", () => ({ usePathname: () => mockPathname() }));
const reduzido = vi.hoisted(() => ({ valor: true }));
vi.mock("framer-motion", async (orig) => ({
  ...(await orig<typeof import("framer-motion")>()),
  useReducedMotion: () => reduzido.valor,
}));

import { BottomNav } from "../BottomNav";

/** Elementos que entram no Tab: tabindex >= 0 explícito (framer põe 0 em motion com whileTap). */
function paradasDeTab(raiz: HTMLElement) {
  return Array.from(raiz.querySelectorAll<HTMLElement>("[tabindex]")).filter(
    (el) => el.tabIndex >= 0
  );
}

const destinos = (papel: string) => menuDoPapel(papel).flatMap((g) => g.items);

describe("BottomNav (T-275 M4)", () => {
  beforeEach(() => {
    reduzido.valor = true;
    mockPathname.mockReturnValue("/saidas");
  });

  it("nav com aria-label, um link por destino com ícone aria-hidden e rótulo", () => {
    render(<BottomNav itens={destinos("fiscal_usina")} />);
    const nav = screen.getByRole("navigation", { name: "Navegação principal" });
    expect(nav.className).toContain("lg:hidden");
    const links = screen.getAllByRole("link");
    expect(links.map((a) => a.textContent)).toEqual(["Usinagem", "Saídas de carga", "Ligantes", "Amostras", "Caminhões"]);
    links.forEach((a) => expect(a.querySelector("svg")?.getAttribute("aria-hidden")).toBe("true"));
  });

  it("cada destino é uma parada de Tab só (o link); o wrapper do toque não entra no Tab", () => {
    const { container } = render(<BottomNav itens={destinos("fiscal_usina")} />);
    expect(screen.getAllByRole("link")).toHaveLength(5);
    expect(paradasDeTab(container)).toHaveLength(0);
  });

  it("destino ativo tem aria-current=page; os outros não", () => {
    render(<BottomNav itens={destinos("fiscal_usina")} />);
    expect(screen.getByRole("link", { name: "Saídas de carga" })).toHaveAttribute("aria-current", "page");
    expect(screen.getByRole("link", { name: "Usinagem" })).not.toHaveAttribute("aria-current");
  });

  it("alvos de 56 px e padding da área segura", () => {
    const { container } = render(<BottomNav itens={destinos("fiscal_usina")} />);
    screen.getAllByRole("link").forEach((a) => expect(a.className).toContain("min-h-[56px]"));
    expect(container.querySelector("nav")?.className).toContain("pb-[env(safe-area-inset-bottom)]");
  });

  it("apontador: 2 destinos (Descarga e Amostras)", () => {
    mockPathname.mockReturnValue("/descarga");
    render(<BottomNav itens={destinos("apontador")} />);
    expect(screen.getAllByRole("link")).toHaveLength(2);
    expect(screen.getByRole("link", { name: "Descarga" })).toHaveAttribute("aria-current", "page");
  });

  it("movimento reduzido: o indicador existe e nenhum elemento usa transform inline", () => {
    const { container } = render(<BottomNav itens={destinos("fiscal_usina")} />);
    expect(container.querySelector("[data-nav-indicador]")).not.toBeNull();
    container.querySelectorAll<HTMLElement>("*").forEach((el) => expect(el.style.transform ?? "").not.toMatch(/translate|scale/));
  });

  it("sem reduzir movimento também renderiza", () => {
    reduzido.valor = false;
    render(<BottomNav itens={destinos("fiscal_usina")} />);
    expect(screen.getAllByRole("link")).toHaveLength(5);
  });
});
