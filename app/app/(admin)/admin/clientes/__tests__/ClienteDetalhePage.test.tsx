import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * 0230: o prazo da NC automática só se edita no cliente que o editor administra agora. A página repete a regra da action:
 * Master que assumiu o cliente A e abre o cliente B vê o prazo do B, mas desabilitado.
 */
const h = vi.hoisted(() => ({
  ctx: { isPlatformAdmin: true, isTenantAdmin: true, tenantId: "A" } as { isPlatformAdmin: boolean; isTenantAdmin: boolean; tenantId: string | null } | null,
}));

vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("notFound");
  },
  redirect: (to: string) => {
    throw new Error(`redirect:${to}`);
  },
}));
vi.mock("@/lib/admin/queries", () => ({
  getAdminContext: async () => h.ctx,
  getTenantById: async (id: string) => ({ id, nome: `Cliente ${id}`, slug: `c-${id}` }),
  getPrazoNcAutomatica: async () => 7,
  getPrazoContestacao: async () => 7,
}));
vi.mock("../[id]/TenantFormPanel", () => ({ TenantFormPanel: () => null }));

import Page from "../[id]/page";

async function propsDoPainel(id: string) {
  const el = (await Page({ params: Promise.resolve({ id }) })) as { props: { children: unknown } };
  // <div><...><div><TenantFormPanel .../></div></div>: desce até o painel.
  const achar = (n: unknown): { props: Record<string, unknown> } | null => {
    if (!n || typeof n !== "object") return null;
    const x = n as { type?: unknown; props?: { children?: unknown } };
    if (typeof x.type === "function" && (x.type as { name?: string }).name === "TenantFormPanel") return x as { props: Record<string, unknown> };
    const filhos = x.props?.children;
    for (const f of Array.isArray(filhos) ? filhos : [filhos]) {
      const r = achar(f);
      if (r) return r;
    }
    return null;
  };
  return achar(el)!.props;
}

describe("/admin/clientes/[id] — edição do prazo da NC automática", () => {
  beforeEach(() => {
    h.ctx = { isPlatformAdmin: true, isTenantAdmin: true, tenantId: "A" };
  });
  it("cliente que o editor administra agora: editável", async () => {
    expect(await propsDoPainel("A")).toMatchObject({ prazoNcAutomaticaDias: 7, podeEditarPrazoNc: true });
  });
  it("outro cliente: o valor aparece, mas sem edição", async () => {
    expect(await propsDoPainel("B")).toMatchObject({ prazoNcAutomaticaDias: 7, podeEditarPrazoNc: false });
  });
  it("Master que não assumiu cliente nenhum: sem edição", async () => {
    h.ctx = { isPlatformAdmin: true, isTenantAdmin: false, tenantId: null };
    expect(await propsDoPainel("A")).toMatchObject({ podeEditarPrazoNc: false });
  });
});
