/**
 * P-01 — "+ Nova empreiteira" só aparece para quem pode gravar (admin do
 * cliente: policy empreiteira_write = is_tenant_admin) e a action usa a mesma
 * função (`podeAdministrar`), recusando com frase clara.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";

const h = vi.hoisted(() => ({
  autorizar: vi.fn(),
  podeEscrever: vi.fn(),
  createEmpreiteira: vi.fn(),
}));

vi.mock("@/lib/auth", () => ({
  requireUser: async () => ({ id: "u" }),
  autorizar: h.autorizar,
  podeAdministrar: (ctx: { isTenantAdmin: boolean; isPlatformAdmin: boolean } | null) =>
    Boolean(ctx && (ctx.isTenantAdmin || ctx.isPlatformAdmin)),
  podeEscrever: h.podeEscrever,
  SO_CONSULTA: "so consulta",
}));
vi.mock("@/lib/empreiteira/queries", () => ({
  listEmpreiteirasCRUD: async () => [],
  createEmpreiteira: h.createEmpreiteira,
  updateEmpreiteira: vi.fn(),
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("../EmpreiteiraListagem", () => ({ EmpreiteiraListagem: () => null }));
vi.mock("../EmpreiteiraFormPanel", () => ({ EmpreiteiraFormPanel: () => null }));
vi.mock("@/components/ui/CadastroFlutuante", () => ({
  CadastroFlutuante: (p: { ctaLabel: string }) => <button>{p.ctaLabel}</button>,
}));

import EmpreiteirasPage from "../page";
import { createEmpreiteiraAction } from "../actions";

const ctx = (isTenantAdmin: boolean) => ({
  userId: "u",
  tenantId: "t",
  isTenantAdmin,
  isPlatformAdmin: false,
});

beforeEach(() => {
  vi.clearAllMocks();
  h.podeEscrever.mockResolvedValue(true);
});

describe("/empreiteiras — botão de cadastro", () => {
  it("gestor/operador (não admin do cliente) não vê '+ Nova empreiteira'", async () => {
    h.autorizar.mockResolvedValue(ctx(false));
    render(await EmpreiteirasPage());
    expect(screen.queryByText("+ Nova empreiteira")).toBeNull();
  });

  it("admin do cliente vê '+ Nova empreiteira'", async () => {
    h.autorizar.mockResolvedValue(ctx(true));
    render(await EmpreiteirasPage());
    expect(screen.getByText("+ Nova empreiteira")).toBeInTheDocument();
  });
});

describe("createEmpreiteiraAction — permissão", () => {
  it("quem não é admin do cliente recebe a frase clara e nada é gravado", async () => {
    h.autorizar.mockResolvedValue(ctx(false));
    const fd = new FormData();
    fd.set("nome", "Empreiteira Exemplo Ltda");
    const r = await createEmpreiteiraAction(null, fd);
    expect(r).toEqual({ ok: false, error: "Só o administrador do cliente cadastra empreiteira." });
    expect(h.createEmpreiteira).not.toHaveBeenCalled();
  });
});
