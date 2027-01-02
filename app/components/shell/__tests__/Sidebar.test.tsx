import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { Sidebar, type SidebarContext } from "../Sidebar";
import { NAV_ITEMS } from "@/lib/nav";
import { NAV_ICON_BY_HREF } from "@/components/icons/nav";

const SIDEBAR_OPEN_GROUPS_KEY = "pavicycle:sidebar-open-groups";

/** Abre um grupo de nav pelo seu toggle (accordion T-82). */
function openGroup(container: HTMLElement, key: string) {
  const toggle = container.querySelector(
    `[data-nav-group-toggle="${key}"]`
  );
  if (toggle) fireEvent.click(toggle);
}

// Mock next/navigation usePathname
const mockPathname = vi.fn<() => string>();
vi.mock("next/navigation", () => ({
  usePathname: () => mockPathname(),
}));

const CTX: SidebarContext = {
  tarefasCount: 0,
  papel: "gestor",
};


/** Elementos que entram no Tab: tabindex >= 0 explícito (framer põe 0 em motion com whileTap). */
function paradasDeTab(raiz: HTMLElement) {
  return Array.from(raiz.querySelectorAll<HTMLElement>("[tabindex]")).filter(
    (el) => el.tabIndex >= 0
  );
}

describe("Sidebar", () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  describe("grafismo da marca", () => {
    it("fica no pé da barra, fora do leitor de tela e do toque, atrás do menu e longe da logo do cliente", () => {
      mockPathname.mockReturnValue("/home");
      const { container } = render(<Sidebar context={CTX} />);
      const barra = container.querySelector("[data-sidebar]")!;
      const desenhos = barra.querySelectorAll("[data-grafismo]");
      expect(desenhos).toHaveLength(1);
      expect(desenhos[0]).toHaveAttribute("aria-hidden", "true");
      expect(desenhos[0]).toHaveClass("pointer-events-none", "absolute", "bottom-0");
      expect(barra.firstElementChild).toBe(desenhos[0]);
      for (const seletor of ["[data-cliente-marca]", "nav", "[data-sidebar-pe]"]) {
        expect(barra.querySelector(seletor), seletor).toHaveClass("relative");
      }
    });
  });

  describe("teclado", () => {
    it("cada item é uma parada de Tab só (o link); o wrapper do toque não entra no Tab", () => {
      mockPathname.mockReturnValue("/home");
      const { container } = render(<Sidebar context={CTX} />);
      const links = container.querySelectorAll("a[data-nav-item]");
      expect(links.length).toBeGreaterThan(0);
      expect(paradasDeTab(container)).toHaveLength(0);
      container.querySelectorAll("li").forEach((li) => expect(li.tabIndex).toBe(-1));
    });
  });

  describe("renderização básica", () => {
    it("renderiza nav-items com labels corretos (grupos abertos)", () => {
      mockPathname.mockReturnValue("/home");
      const { container } = render(<Sidebar context={CTX} />);
      openGroup(container, "usina");
      openGroup(container, "laboratorio");
      expect(screen.getByText("Visão geral")).toBeInTheDocument();
      expect(screen.getByText("Notas fiscais")).toBeInTheDocument();
      expect(screen.getByText("Usinagem")).toBeInTheDocument();
      expect(screen.getByText("Ensaios")).toBeInTheDocument();
      expect(screen.queryByText("Pendências")).toBeNull();
      expect(screen.queryByText("Controle Tecnológico")).toBeNull();
    });

    // T-84 (rebranding): o PNG verde saiu; o lockup agora é SVG inline, na
    // variante `reverse` (mono claro) porque o drawer é Forest Ink.
    it("lockup PaviTrack.Studio reverso no pé da barra", () => {
      mockPathname.mockReturnValue("/home");
      const { container } = render(<Sidebar context={CTX} />);
      expect(container.querySelector('[data-brand-wordmark="reverse"]')).toHaveAttribute("aria-label", "PaviTrack.Studio");
    });

    it("expõe data-sidebar no root", () => {
      mockPathname.mockReturnValue("/home");
      const { container } = render(<Sidebar context={CTX} />);
      const root = container.querySelector("[data-sidebar]");
      expect(root).not.toBeNull();
    });

    it("T-63: item Tarefas presente", () => {
      mockPathname.mockReturnValue("/home");
      render(<Sidebar context={CTX} />);
      expect(screen.getByText("Tarefas")).toBeInTheDocument();
    });

    it("T-63: badge de tarefas oculto com count 0", () => {
      mockPathname.mockReturnValue("/home");
      render(<Sidebar context={CTX} />);
      expect(screen.queryByTestId("nav-badge-tarefas")).toBeNull();
    });

    it("T-63: badge mostra o count quando > 0", () => {
      mockPathname.mockReturnValue("/home");
      render(<Sidebar context={{ ...CTX, tarefasCount: 7 }} />);
      const badge = screen.getByTestId("nav-badge-tarefas");
      expect(badge).toHaveTextContent("7");
    });

    it("0204: sem pendentes (ou sem a prop) não há selo em Aplicação", () => {
      mockPathname.mockReturnValue("/home");
      const { container } = render(<Sidebar context={CTX} />);
      openGroup(container, "pista");
      expect(screen.queryByTestId("nav-badge-aplicacoes")).toBeNull();
      render(<Sidebar context={{ ...CTX, aplicacoesPendentes: 0 }} />);
      expect(screen.queryByTestId("nav-badge-aplicacoes")).toBeNull();
    });

    it("0204: com pendentes o selo fica no item Aplicação, com número e nome para o leitor de tela", () => {
      mockPathname.mockReturnValue("/home");
      const { container } = render(<Sidebar context={{ ...CTX, aplicacoesPendentes: 3 }} />);
      openGroup(container, "pista");
      const selo = screen.getByTestId("nav-badge-aplicacoes");
      expect(selo).toHaveTextContent("3");
      // (o painel animado fica `visibility: hidden` no jsdom, então confere o nome pelo atributo e pelo papel)
      expect(selo.getAttribute("role")).toBe("img");
      expect(selo.getAttribute("aria-label")).toBe("3 aplicações pendentes de decisão");
      expect(selo.closest("a")?.getAttribute("data-nav-item")).toBe("/aplicacoes");
    });

    it("0204: acima de 99 mostra 99+", () => {
      mockPathname.mockReturnValue("/home");
      render(<Sidebar context={{ ...CTX, aplicacoesPendentes: 120 }} />);
      expect(screen.getByTestId("nav-badge-aplicacoes")).toHaveTextContent("99+");
    });
  });

  describe("item ativo", () => {
    it("marca /home como ativo quando pathname=/home", () => {
      mockPathname.mockReturnValue("/home");
      const { container } = render(<Sidebar context={CTX} />);
      const home = container.querySelector('[data-nav-item="/home"]');
      expect(home?.getAttribute("data-active")).toBe("true");
      openGroup(container, "usina");
      const nfe = container.querySelector('[data-nav-item="/nfe"]');
      expect(nfe?.getAttribute("data-active")).toBe("false");
    });

    it("marca /nfe como ativo quando pathname=/nfe/123 (prefixo)", () => {
      mockPathname.mockReturnValue("/nfe/123");
      const { container } = render(<Sidebar context={CTX} />);
      const nfe = container.querySelector('[data-nav-item="/nfe"]');
      expect(nfe?.getAttribute("data-active")).toBe("true");
    });

    it("nenhum item ativo quando pathname fora da nav (ex.: /obras)", () => {
      mockPathname.mockReturnValue("/obras");
      const { container } = render(<Sidebar context={CTX} />);
      for (const g of ["acompanhar", "fazer_agora", "usina", "pista", "laboratorio", "acervo", "cadastros"]) {
        openGroup(container, g);
      }
      const all = container.querySelectorAll("[data-nav-item]");
      expect(all.length).toBeGreaterThan(0);
      all.forEach((el) => {
        expect(el.getAttribute("data-active")).toBe("false");
      });
    });

    it("data-active do root reflete href ativo", () => {
      mockPathname.mockReturnValue("/lotes");
      const { container } = render(<Sidebar context={CTX} />);
      const root = container.querySelector("[data-sidebar]");
      expect(root?.getAttribute("data-active")).toBe("/lotes");
    });

    it("data-active do root é vazio quando nada ativo", () => {
      mockPathname.mockReturnValue("/obras");
      const { container } = render(<Sidebar context={CTX} />);
      const root = container.querySelector("[data-sidebar]");
      expect(root?.getAttribute("data-active")).toBe("");
    });
  });

  describe("T-82: agrupadores colapsáveis", () => {
    it("grupo com item ativo abre por default", () => {
      mockPathname.mockReturnValue("/lotes");
      const { container } = render(<Sidebar context={CTX} />);
      const toggle = container.querySelector(
        '[data-nav-group-toggle="usina"]'
      );
      expect(toggle?.getAttribute("data-open")).toBe("true");
      expect(screen.getByText("Usinagem")).toBeInTheDocument();
    });

    it("grupo sem item ativo começa fechado", () => {
      mockPathname.mockReturnValue("/home");
      const { container } = render(<Sidebar context={CTX} />);
      const toggle = container.querySelector(
        '[data-nav-group-toggle="cadastros"]'
      );
      expect(toggle?.getAttribute("data-open")).toBe("false");
      // T-159 fatia 3: grupo fechado agora COLAPSADO (grid-rows 0fr +
      // invisible), não desmontado — jsdom não computa CSS do Tailwind, então
      // o contrato testável é o data-open do painel + presença no DOM.
      expect(
        container
          .querySelector('[data-nav-group-panel="cadastros"]')
          ?.getAttribute("data-open")
      ).toBe("false");
      expect(screen.getByText("Fornecedores")).toBeInTheDocument();
    });

    it("toggle abre e fecha o grupo", () => {
      mockPathname.mockReturnValue("/home");
      const { container } = render(<Sidebar context={CTX} />);
      const toggle = container.querySelector(
        '[data-nav-group-toggle="cadastros"]'
      ) as HTMLElement;

      fireEvent.click(toggle);
      expect(toggle.getAttribute("data-open")).toBe("true");
      expect(screen.getByText("Fornecedores")).toBeInTheDocument();

      fireEvent.click(toggle);
      expect(toggle.getAttribute("data-open")).toBe("false");
      // T-159 fatia 3: fechado = colapsado, não desmontado (ver nota acima).
      expect(
        container
          .querySelector('[data-nav-group-panel="cadastros"]')
          ?.getAttribute("data-open")
      ).toBe("false");
      expect(screen.getByText("Fornecedores")).toBeInTheDocument();
    });

    it("persiste estado de grupos abertos entre montagens (localStorage)", () => {
      mockPathname.mockReturnValue("/home");
      const { container, unmount } = render(<Sidebar context={CTX} />);
      const toggle = container.querySelector(
        '[data-nav-group-toggle="cadastros"]'
      ) as HTMLElement;
      fireEvent.click(toggle);
      expect(
        window.localStorage.getItem(SIDEBAR_OPEN_GROUPS_KEY)
      ).toContain("cadastros");
      unmount();

      const { container: container2 } = render(<Sidebar context={CTX} />);
      const toggle2 = container2.querySelector(
        '[data-nav-group-toggle="cadastros"]'
      );
      expect(toggle2?.getAttribute("data-open")).toBe("true");
    });

    it("troca de rota não fecha grupos que o usuário deixou abertos", () => {
      mockPathname.mockReturnValue("/home");
      const { container, rerender } = render(<Sidebar context={CTX} />);
      const databaseToggle = container.querySelector(
        '[data-nav-group-toggle="cadastros"]'
      ) as HTMLElement;
      fireEvent.click(databaseToggle);
      expect(databaseToggle.getAttribute("data-open")).toBe("true");

      mockPathname.mockReturnValue("/lotes");
      rerender(<Sidebar context={CTX} />);
      const cadeiaToggle = container.querySelector(
        '[data-nav-group-toggle="usina"]'
      );
      const databaseToggleAfter = container.querySelector(
        '[data-nav-group-toggle="cadastros"]'
      );
      expect(cadeiaToggle?.getAttribute("data-open")).toBe("true");
      expect(databaseToggleAfter?.getAttribute("data-open")).toBe("true");
    });

    it("T-264: gaveta fechada no celular fica invisível (fora do foco do teclado e do leitor de tela); aberta, não", () => {
      mockPathname.mockReturnValue("/lotes");
      const { container, rerender } = render(<Sidebar context={CTX} />);
      const fechada = container.querySelector("[data-sidebar]")?.className ?? "";
      expect(fechada).toContain("max-lg:invisible");
      // T-275 M4: o movimento é do Framer Motion; nunca `transition-all`
      expect(fechada).not.toContain("transition-all");
      rerender(<Sidebar context={CTX} mobileAberto />);
      expect(container.querySelector("[data-sidebar]")?.className).not.toContain("max-lg:invisible");
      // grupo aberto herda a visibilidade da gaveta: nunca força `visible` por cima do `invisible` do pai
      const paineis = [...container.querySelectorAll("[data-nav-group-panel]")].filter((p) => p.getAttribute("data-open") === "true");
      expect(paineis.length).toBeGreaterThan(0);
      for (const p of paineis) expect(p.className.split(/\s+/)).not.toContain("visible");
    });

    it("drawer mobile continua funcionando com os grupos", () => {
      mockPathname.mockReturnValue("/lotes");
      const { container } = render(
        <Sidebar context={CTX} mobileAberto />
      );
      const root = container.querySelector("[data-sidebar]");
      expect(root?.getAttribute("data-drawer-open")).toBe("true");
      expect(screen.getByText("Usinagem")).toBeInTheDocument();
    });
  });

  describe("T-275: menu por papel, ícones e grupo ativo", () => {
    it("apontador vê só Descarga e Amostras", () => {
      mockPathname.mockReturnValue("/descarga");
      const { container } = render(<Sidebar context={{ ...CTX, papel: "apontador" }} />);
      const itens = [...container.querySelectorAll("[data-nav-item]")];
      expect(itens.map((i) => i.getAttribute("data-nav-item"))).toEqual(["/descarga", "/amostras"]);
      expect(screen.getByText("Descarga")).toBeInTheDocument();
      expect(container.querySelectorAll("[data-nav-group-toggle]")).toHaveLength(2);
    });

    it("gestor vê os 7 títulos de grupo, só texto (sem ícone no título)", () => {
      mockPathname.mockReturnValue("/home");
      const { container } = render(<Sidebar context={CTX} />);
      const titulos = [...container.querySelectorAll("[data-nav-group-toggle]")].map((t) => t.textContent?.trim());
      expect(titulos).toEqual(["Acompanhar", "Fazer agora", "Usina", "Pista", "Laboratório", "Acervo", "Cadastros"]);
      // o título não leva ícone de menu: o único svg do botão é a seta de abrir/fechar, fora do rótulo
      container.querySelectorAll("[data-nav-group-toggle]").forEach((t) => {
        expect(t.querySelectorAll("svg")).toHaveLength(1);
        expect(t.firstElementChild!.querySelector("svg")).toBeNull();
      });
    });

    it("papel desconhecido recebe o menu do visualizador", () => {
      mockPathname.mockReturnValue("/home");
      const { container } = render(<Sidebar context={{ ...CTX, papel: null }} />);
      const titulos = [...container.querySelectorAll("[data-nav-group-toggle]")].map((t) => t.textContent?.replace("▶", "").trim());
      expect(titulos).toEqual(["Acompanhar", "Fazer agora", "Usina", "Laboratório", "Acervo"]);
    });

    it("todo item do menu tem ícone mapeado; na tela o ícone é aria-hidden", () => {
      for (const item of NAV_ITEMS) expect(NAV_ICON_BY_HREF[item.href], item.href).toBeDefined();
      mockPathname.mockReturnValue("/home");
      const { container } = render(<Sidebar context={CTX} />);
      const links = container.querySelectorAll("[data-nav-item]");
      expect(links).toHaveLength(NAV_ITEMS.filter((i) => !i.href.startsWith("/admin")).length);
      links.forEach((a) => {
        const svg = a.querySelector("svg");
        expect(svg).not.toBeNull();
        expect(svg?.getAttribute("aria-hidden")).toBe("true");
      });
    });

    it("item ativo e seu grupo abrem na primeira renderização; outros grupos ficam fechados", () => {
      mockPathname.mockReturnValue("/saidas");
      const { container } = render(<Sidebar context={CTX} />);
      const aberto = (k: string) => container.querySelector(`[data-nav-group-toggle="${k}"]`)?.getAttribute("data-open");
      expect(aberto("usina")).toBe("true");
      expect(aberto("pista")).toBe("false");
      expect(container.querySelector('[data-nav-item="/saidas"]')?.getAttribute("data-active")).toBe("true");
    });

    it("/fichas/nova marca Fichas de ensaio e abre Laboratório", () => {
      mockPathname.mockReturnValue("/fichas/nova");
      const { container } = render(<Sidebar context={CTX} />);
      expect(container.querySelector('[data-nav-item="/fichas"]')?.getAttribute("data-active")).toBe("true");
      expect(container.querySelector('[data-nav-group-toggle="laboratorio"]')?.getAttribute("data-open")).toBe("true");
    });

    it("/pendencias não marca item nenhum", () => {
      mockPathname.mockReturnValue("/pendencias");
      const { container } = render(<Sidebar context={CTX} />);
      expect(container.querySelector("[data-sidebar]")?.getAttribute("data-active")).toBe("");
    });
  });

  describe("T-275 M3: menu unificado (administração e Plataforma)", () => {
    const titulos = (c: HTMLElement) =>
      [...c.querySelectorAll("[data-nav-group-toggle]")].map((t) => t.textContent?.replace("▶", "").trim());

    it("gestor não vê grupos da administração", () => {
      mockPathname.mockReturnValue("/home");
      const { container } = render(<Sidebar context={CTX} />);
      expect(titulos(container)).not.toContain("Implantação");
      expect(container.querySelector('[data-nav-item="/admin"]')).toBeNull();
    });

    it("admin do cliente: 7 grupos + 3 da administração, sem Plataforma", () => {
      mockPathname.mockReturnValue("/home");
      const { container } = render(<Sidebar context={{ ...CTX, papel: "admin", administra: true }} />);
      expect(titulos(container)).toEqual([
        "Acompanhar", "Fazer agora", "Usina", "Pista", "Laboratório", "Acervo", "Cadastros",
        "Implantação", "Pessoas e acesso", "Regras técnicas",
      ]);
      expect(container.querySelector('[data-nav-item="/admin/clientes"]')).toBeNull();
    });

    it("Contratos (0270): operador só vê o item quando está ligado a uma empresa", () => {
      mockPathname.mockReturnValue("/home");
      const sem = render(<Sidebar context={{ ...CTX, papel: "operador" }} />);
      expect(sem.container.querySelector('[data-nav-item="/contratos"]')).toBeNull();
      sem.unmount();
      const com = render(<Sidebar context={{ ...CTX, papel: "operador", contratos: true }} />);
      expect(com.container.querySelector('[data-nav-item="/contratos"]')).not.toBeNull();
    });

    it("Master Admin: Plataforma é o primeiro grupo", () => {
      mockPathname.mockReturnValue("/home");
      const { container } = render(
        <Sidebar context={{ ...CTX, papel: "admin", administra: true, plataforma: true }} />
      );
      expect(titulos(container)[0]).toBe("Plataforma");
      expect(titulos(container)).toHaveLength(11);
    });

    it("em rota de administração, o item e o grupo ficam marcados/abertos; /admin não marca o filho", () => {
      mockPathname.mockReturnValue("/admin/sondagens/unidades");
      const { container } = render(<Sidebar context={{ ...CTX, papel: "admin", administra: true }} />);
      expect(container.querySelector('[data-nav-item="/admin/sondagens/unidades"]')?.getAttribute("data-active")).toBe("true");
      expect(container.querySelector('[data-nav-item="/admin"]')?.getAttribute("data-active")).toBe("false");
      expect(container.querySelector('[data-nav-group-toggle="regras"]')?.getAttribute("data-open")).toBe("true");
    });
  });

  describe("T-275 M4: gaveta no celular (movimento)", () => {
    const original = window.matchMedia;
    /** Celular: `(min-width: 1024px)` não casa; o resto casa (movimento reduzido ligado, como a suíte). */
    function celular() {
      window.matchMedia = ((q: string) => ({
        matches: !q.includes("min-width"),
        media: q,
        addEventListener() {},
        removeEventListener() {},
      })) as unknown as typeof window.matchMedia;
    }
    beforeEach(() => celular());
    afterEach(() => {
      window.matchMedia = original;
    });

    it("no celular o Framer assume a gaveta (data-motion) e fechada ela fica invisível, sem overlay", () => {
      mockPathname.mockReturnValue("/home");
      const { container } = render(<Sidebar context={CTX} />);
      const aside = container.querySelector("[data-sidebar]") as HTMLElement;
      expect(aside.getAttribute("data-motion")).toBe("true");
      expect(aside.className).toContain("max-lg:invisible");
      expect(container.querySelector("[data-drawer-overlay]")).toBeNull();
    });

    it("aberta: overlay aparece, ESC e clique no overlay chamam onFecharMobile", () => {
      mockPathname.mockReturnValue("/home");
      const fechar = vi.fn();
      const { container } = render(<Sidebar context={CTX} mobileAberto onFecharMobile={fechar} />);
      expect(container.querySelector("[data-sidebar]")?.className).not.toContain("max-lg:invisible");
      fireEvent.keyDown(document, { key: "Escape" });
      expect(fechar).toHaveBeenCalledTimes(1);
      fireEvent.click(container.querySelector("[data-drawer-overlay]") as HTMLElement);
      expect(fechar).toHaveBeenCalledTimes(2);
    });

    it("movimento reduzido: nenhum elemento da gaveta aberta tem translate/scale inline", () => {
      mockPathname.mockReturnValue("/home");
      const { container } = render(<Sidebar context={CTX} mobileAberto />);
      container.querySelectorAll<HTMLElement>("*").forEach((el) => expect(el.style.transform ?? "").not.toMatch(/translate|scale/));
    });

    it("sem gaveta (usuário da barra inferior): a sidebar some no celular e não tem overlay nem ESC", () => {
      mockPathname.mockReturnValue("/home");
      const fechar = vi.fn();
      const { container } = render(<Sidebar context={CTX} mobileAberto gaveta={false} onFecharMobile={fechar} />);
      expect(container.querySelector("[data-sidebar]")?.className).toContain("max-lg:hidden");
      expect(container.querySelector("[data-drawer-overlay]")).toBeNull();
      fireEvent.keyDown(document, { key: "Escape" });
      expect(fechar).not.toHaveBeenCalled();
    });

    it("o item ativo tem um indicador único (layoutId) e os demais não", () => {
      mockPathname.mockReturnValue("/lotes");
      const { container } = render(<Sidebar context={CTX} />);
      expect(container.querySelectorAll("[data-nav-indicador]")).toHaveLength(1);
      expect(container.querySelector('[data-nav-item="/lotes"] [data-nav-indicador]')).not.toBeNull();
    });
  });

});
