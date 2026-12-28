import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";

const h = vi.hoisted(() => ({
  ctx: { isPlatformAdmin: false, isTenantAdmin: true, tenantId: "A" } as { isPlatformAdmin: boolean; isTenantAdmin: boolean; tenantId: string | null },
  painel: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("notFound");
  },
}));
vi.mock("@/lib/admin/queries", () => ({
  requireAdmin: async () => h.ctx,
  getTenantById: async (id: string) => ({ id, nome: `Cliente ${id}` }),
  getPrazoNcAutomatica: async () => 7,
  getPrazoContestacao: async () => 7,
}));
vi.mock("../../clientes/[id]/TenantFormPanel", () => ({
  TenantFormPanel: (p: unknown) => {
    h.painel(p);
    return null;
  },
}));

import Page from "../page";

describe("/admin/minha-empresa", () => {
  beforeEach(() => {
    h.painel.mockClear();
    h.ctx = { isPlatformAdmin: false, isTenantAdmin: true, tenantId: "A" };
  });

  it("administrador do cliente abre o cadastro da própria empresa, com o prazo editável", async () => {
    render(await Page());
    expect(screen.getByRole("heading", { level: 1, name: "Minha empresa" })).toBeInTheDocument();
    expect(h.painel.mock.calls[0][0]).toMatchObject({ tenant: { id: "A" }, isOwnTenant: true, soEmpresa: true, prazoNcAutomaticaDias: 7, podeEditarPrazoNc: true });
  });

  it("Master sem ser administrador do cliente vê o prazo sem poder mudar", async () => {
    h.ctx = { isPlatformAdmin: true, isTenantAdmin: false, tenantId: "A" };
    render(await Page());
    expect(h.painel.mock.calls[0][0]).toMatchObject({ podeEditarPrazoNc: false });
  });

  it("sem cliente ativo não há o que mostrar", async () => {
    h.ctx = { isPlatformAdmin: true, isTenantAdmin: false, tenantId: null };
    await expect(Page()).rejects.toThrow("notFound");
  });
});
