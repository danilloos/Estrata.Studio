import { describe, it, expect, vi } from "vitest";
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
vi.mock("@/lib/build-info", () => ({ getBuildNumber: () => "123" }));

import AdminIndexPage from "../page";

describe("/admin — visão geral (T-168b)", () => {
  it("mostra as pendências de configuração e mantém os KPIs", async () => {
    render(await AdminIndexPage());

    const secao = screen.getByTestId("pendencias-implantacao");
    expect(within(secao).getByText("Concessão Alfa")).toBeTruthy();
    expect(within(secao).getByRole("link", { name: "Resolver →" }).getAttribute("href")).toBe(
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
