import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";

const ctxAdmin = vi.hoisted(() => ({
  atual: { userId: "u1", tenantNome: "Concessão X", isPlatformAdmin: false, impersonandoDe: null } as Record<string, unknown>,
  negar: false,
}));
vi.mock("@/lib/admin/queries", () => ({
  requireAdmin: async () => {
    if (ctxAdmin.negar) throw new Error("NEXT_REDIRECT");
    return ctxAdmin.atual;
  },
}));
// T-275 M3: o menu é a Sidebar compartilhada (usa a rota atual).
const pathnameMock = vi.hoisted(() => ({ valor: "/admin" }));
vi.mock("next/navigation", () => ({ usePathname: () => pathnameMock.valor, useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }));
const aceiteMock = vi.fn();
vi.mock("@/lib/lgpd/aceite", () => ({
  exigirAceiteVigente: (...a: unknown[]) => aceiteMock(...a),
}));
const versoesMock = vi.fn(async () => [{ versao: 1 }] as unknown[]);
vi.mock("@/lib/lgpd/politica_queries", () => ({ listVersoesPolitica: () => versoesMock() }));
vi.mock("@/components/shell/InactivityWatchdog", () => ({ InactivityWatchdog: () => null }));
vi.mock("@/components/shell/ClienteSwitcher", () => ({ ClienteSwitcher: () => null }));
vi.mock("@/lib/platform/queries", () => ({
  getPlatformContexto: async () => null,
  listClientesAtivos: async () => [],
}));
vi.mock("@/components/ui/BackLink", () => ({
  BackLink: ({ label, href, className }: { label: string; href: string; className?: string }) => (
    <nav aria-label="Voltar" className={className}>
      <a href={href}>{label}</a>
    </nav>
  ),
}));

import AdminLayout from "../layout";

beforeEach(() => {
  ctxAdmin.negar = false;
  ctxAdmin.atual = { userId: "u1", tenantNome: "Concessão X", isPlatformAdmin: false, impersonandoDe: null };
  pathnameMock.valor = "/admin";
});

describe("AdminLayout — aceite dos Termos (T-259)", () => {
  it("confere o aceite da versão vigente do usuário", async () => {
    render(await AdminLayout({ children: <p>conteúdo</p> }));
    expect(aceiteMock).toHaveBeenCalledWith("u1", false);
  });
});

describe("AdminLayout — aviso da política de privacidade (T-269)", () => {
  it("cliente sem política cadastrada vê o aviso com link para /admin/privacidade", async () => {
    versoesMock.mockResolvedValueOnce([]);
    const { container } = render(await AdminLayout({ children: <p>conteúdo</p> }));
    expect(container.querySelector("[data-aviso-politica]")).toHaveTextContent(/cadastre ou confirme a política de privacidade do seu cliente/i);
    expect(screen.getAllByRole("link", { name: "Abrir Privacidade" })[0]).toHaveAttribute("href", "/admin/privacidade");
  });

  it("com política cadastrada não mostra o aviso, e o menu tem Privacidade", async () => {
    const { container } = render(await AdminLayout({ children: <p>conteúdo</p> }));
    expect(container.querySelector("[data-aviso-politica]")).toBeNull();
    // grupo fechado fica com visibility:hidden (fora da árvore de acessibilidade): busca pela rota
    expect(container.querySelector('[data-nav-item="/admin/privacidade"]')).toHaveTextContent("Privacidade");
  });
});

describe("AdminLayout — menu lateral (T-193)", () => {
  it("lista Unidades geotécnicas e Cota da malha, com as rotas do acervo de sondagens", async () => {
    const { container } = render(await AdminLayout({ children: <p>conteúdo</p> }));
    const item = (href: string) => container.querySelector(`[data-nav-item="${href}"]`);
    expect(item("/admin/sondagens/unidades")).toHaveTextContent("Unidades geotécnicas");
    expect(item("/admin/sondagens/cota-malha")).toHaveTextContent("Cota da malha");
    // já existentes continuam
    expect(item("/admin/pavimento-camadas")).toHaveTextContent("Camadas de pavimento");
  });
});

describe("AdminLayout — gaveta no celular (T-230, agora a Sidebar compartilhada)", () => {
  it("botão Abrir menu de navegação abre a gaveta; ESC, overlay e link fecham", async () => {
    const { container } = render(await AdminLayout({ children: <p>conteúdo</p> }));
    const aside = container.querySelector("[data-sidebar]") as HTMLElement;
    expect(aside.getAttribute("data-drawer-open")).toBe("false");
    expect(aside.className).toContain("max-lg:invisible");

    const botao = screen.getByRole("button", { name: "Abrir menu de navegação" });
    expect(botao).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(botao);
    expect(botao).toHaveAttribute("aria-expanded", "true");
    expect(aside.getAttribute("data-drawer-open")).toBe("true");

    fireEvent.keyDown(document, { key: "Escape" });
    expect(aside.getAttribute("data-drawer-open")).toBe("false");

    fireEvent.click(botao);
    fireEvent.click(container.querySelector("[data-drawer-overlay]") as HTMLElement);
    expect(aside.getAttribute("data-drawer-open")).toBe("false");

    fireEvent.click(botao);
    fireEvent.click(container.querySelector('[data-nav-item="/admin/obras"]') as HTMLElement);
    expect(aside.getAttribute("data-drawer-open")).toBe("false");
  });
});

describe("AdminLayout — menu único (T-275 M3)", () => {
  const titulos = (c: HTMLElement) =>
    [...c.querySelectorAll("[data-nav-group-toggle]")].map((t) => t.textContent?.replace("▶", "").trim());

  it("renderiza a Sidebar compartilhada: 7 grupos da operação + 3 da administração, sem Plataforma", async () => {
    const { container } = render(await AdminLayout({ children: <p>conteúdo</p> }));
    expect(titulos(container)).toEqual([
      "Acompanhar", "Fazer agora", "Usina", "Pista", "Laboratório", "Acervo", "Cadastros",
      "Implantação", "Pessoas e acesso", "Regras técnicas",
    ]);
  });

  it("itens só do Master (Concessões, Master Admins, Insumos padrão) ficam ocultos para o admin do cliente", async () => {
    const { container } = render(await AdminLayout({ children: <p>conteúdo</p> }));
    for (const href of ["/admin/clientes", "/admin/master-admins", "/admin/insumos"]) {
      expect(container.querySelector(`[data-nav-item="${href}"]`)).toBeNull();
    }
  });

  it("Master Admin vê Plataforma como primeiro grupo", async () => {
    ctxAdmin.atual = { ...ctxAdmin.atual, isPlatformAdmin: true };
    const { container } = render(await AdminLayout({ children: <p>conteúdo</p> }));
    expect(titulos(container)[0]).toBe("Plataforma");
    expect(container.querySelector('[data-nav-item="/admin/clientes"]')).not.toBeNull();
  });

  it("em rota de administração, item ativo e grupo aberto", async () => {
    pathnameMock.valor = "/admin/usuarios";
    const { container } = render(await AdminLayout({ children: <p>conteúdo</p> }));
    expect(container.querySelector('[data-nav-item="/admin/usuarios"]')?.getAttribute("data-active")).toBe("true");
    expect(container.querySelector('[data-nav-group-toggle="pessoas"]')?.getAttribute("data-open")).toBe("true");
  });

  it("segue exigindo admin: quando requireAdmin redireciona, o layout não renderiza", async () => {
    ctxAdmin.negar = true;
    await expect(AdminLayout({ children: <p>conteúdo</p> })).rejects.toThrow("NEXT_REDIRECT");
  });

  it("mantém a faixa 'Administração de {cliente}' e o link Voltar à operação", async () => {
    render(await AdminLayout({ children: <p>conteúdo</p> }));
    expect(screen.getByText("Administração de Concessão X")).toBeInTheDocument();
  });

  it("o link Voltar à operação não quebra em duas linhas no celular", async () => {
    render(await AdminLayout({ children: <p>conteúdo</p> }));
    const link = screen.getByRole("link", { name: "Voltar à operação" });
    const nav = link.closest("nav") as HTMLElement;
    expect(nav.className).toContain("whitespace-nowrap");
    expect(nav.className).toContain("shrink-0");
  });
});
