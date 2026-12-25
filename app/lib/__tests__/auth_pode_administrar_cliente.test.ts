import { describe, it, expect, vi } from "vitest";

/**
 * `podeAdministrarCliente`: só o administrador do próprio cliente. É a regra das funções do banco que
 * exigem `is_tenant_admin()` (ex.: descarte de arquivo de superfície). O administrador da plataforma,
 * sozinho, não passa: a tela não mostra um botão que o banco recusa.
 */
vi.mock("@/lib/supabase-server", () => ({ createServerClient: async () => ({}) }));
vi.mock("next/headers", () => ({
  cookies: () => ({ get: () => undefined, set: () => {}, delete: () => {} }),
}));
vi.mock("next/navigation", () => ({ redirect: vi.fn() }));

import { podeAdministrar, podeAdministrarCliente } from "../auth";

const ctx = (isTenantAdmin: boolean, isPlatformAdmin: boolean) => ({ userId: "u", tenantId: "t", isTenantAdmin, isPlatformAdmin });

describe("podeAdministrarCliente", () => {
  it("aceita o administrador do cliente", () => {
    expect(podeAdministrarCliente(ctx(true, false))).toBe(true);
    expect(podeAdministrarCliente(ctx(true, true))).toBe(true);
  });

  it("recusa o administrador da plataforma que não administra o cliente", () => {
    expect(podeAdministrarCliente(ctx(false, true))).toBe(false);
    expect(podeAdministrar(ctx(false, true))).toBe(true);
  });

  it("recusa quem não administra e quem não tem sessão", () => {
    expect(podeAdministrarCliente(ctx(false, false))).toBe(false);
    expect(podeAdministrarCliente(null)).toBe(false);
  });
});
