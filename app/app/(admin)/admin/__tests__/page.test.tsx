import { beforeEach, describe, it, expect, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";

vi.mock("@/lib/admin/queries", () => ({
  getAdminContext: async () => ({ tenantNome: "Cliente Exemplo", isPlatformAdmin: false }),
  listProjetos: async () => [{ id: "p1" }, { id: "p2" }],
  listUsuarios: async () => [
    { is_tenant_admin: true, bloqueado: false },
    { is_tenant_admin: false, bloqueado: true },
    { is_tenant_admin: false, bloqueado: false },
  ],
}));
vi.mock("@/lib/malha/queries", () => ({
  pendenciasDeImplantacao: async () => [
    {
      id: "c1",
      nome: "Concessão Alfa",
      verificado: true,
      pendencias: [{ tipo: "sem_malha", etapa: "malha" }],
    },
  ],
}));
const h = vi.hoisted(() => ({ guarda: null as { anos: number | null; desde: string | null } | null }));
vi.mock("@/lib/lgpd/guarda_carga_queries", () => ({ getGuardaCarga: async () => h.guarda }));
vi.mock("@/lib/build-info", () => ({ getBuildNumber: () => "123" }));

import AdminIndexPage from "../page";

beforeEach(() => {
  h.guarda = { anos: 35, desde: "2026-01-01T00:00:00Z" };
});

describe("/admin: aviso do prazo de guarda das cargas", () => {
  it("cliente sem prazo vê o aviso com o caminho; com prazo, não", async () => {
    h.guarda = { anos: null, desde: null };
    const { unmount } = render(await AdminIndexPage());
    expect(screen.getByTestId("aviso-guarda-carga")).toHaveTextContent("Nada é anonimizado");
    expect(screen.getByRole("link", { name: "Definir prazo" })).toHaveAttribute("href", "/admin/privacidade");
    unmount();
    h.guarda = { anos: 35, desde: "2026-01-01T00:00:00Z" };
    render(await AdminIndexPage());
    expect(screen.queryByTestId("aviso-guarda-carga")).toBeNull();
  });

  it("falha na leitura não acusa falta de prazo", async () => {
    h.guarda = null;
    render(await AdminIndexPage());
    expect(screen.queryByTestId("aviso-guarda-carga")).toBeNull();
  });
});

describe("/admin — visão geral (T-168b)", () => {
  it("mostra as pendências de configuração e mantém os KPIs", async () => {
    render(await AdminIndexPage());

    const secao = screen.getByTestId("pendencias-implantacao");
    expect(within(secao).getByText("Concessão Alfa")).toBeTruthy();
    expect(within(secao).getByRole("link", { name: "Resolver" }).getAttribute("href")).toBe(
      "/admin/implantacao?concessao=c1&etapa=malha"
    );

    expect(screen.getByRole("link", { name: /Projetos/ }).getAttribute("href")).toBe("/admin/projetos");
    expect(screen.getByRole("link", { name: /Acessos bloqueados/ })).toBeTruthy();
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Cliente Exemplo");
  });

  it("a seção fica entre o cabeçalho e os KPIs", async () => {
    render(await AdminIndexPage());
    const secao = screen.getByTestId("pendencias-implantacao");
    const kpi = screen.getByRole("link", { name: /Projetos/ });
    expect(secao.compareDocumentPosition(kpi) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});
