import { describe, it, expect, vi, beforeEach } from "vitest";

const h = vi.hoisted(() => ({
  tenant: vi.fn(),
  projetos: vi.fn(),
  autorizar: vi.fn(),
  warn: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase-server", () => ({
  createServerClient: () =>
    Promise.resolve({
      from: (t: string) =>
        t === "tenant"
          ? { select: () => ({ maybeSingle: h.tenant }) }
          : { select: () => ({ is: () => ({ order: h.projetos }) }) },
    }),
}));
vi.mock("@/lib/auth", () => ({
  autorizar: h.autorizar,
  podeAdministrar: (c: { isTenantAdmin: boolean; isPlatformAdmin: boolean } | null) =>
    Boolean(c && (c.isTenantAdmin || c.isPlatformAdmin)),
}));
vi.mock("@/lib/logger", () => ({ logger: { warn: h.warn, error: vi.fn() } }));

import { carregarMarca, podeVerPainel } from "../marca_queries";

beforeEach(() => vi.clearAllMocks());

describe("T-210 carregarMarca", () => {
  it("mapeia cliente e concessões", async () => {
    h.tenant.mockResolvedValue({ data: { nome: "Concessionária Exemplo", logo_url: "u" }, error: null });
    h.projetos.mockResolvedValue({ data: [{ id: "p1", nome: "Rota", logo_url: null }], error: null });
    expect(await carregarMarca()).toEqual({
      tenantNome: "Concessionária Exemplo", tenantLogoUrl: "u",
      concessoes: [{ id: "p1", nome: "Rota", logoUrl: null }],
    });
  });

  it("falha de leitura: marca neutra e aviso no log", async () => {
    h.tenant.mockResolvedValue({ data: null, error: { message: "x" } });
    h.projetos.mockResolvedValue({ data: null, error: { message: "y" } });
    expect(await carregarMarca()).toEqual({ tenantNome: "PaviTrack.Studio", tenantLogoUrl: null, concessoes: [] });
    expect(h.warn).toHaveBeenCalled();
  });
});

describe("T-210 podeVerPainel", () => {
  it("admin do cliente e Master Admin veem; membro comum e sem sessão não", async () => {
    h.autorizar.mockResolvedValueOnce({ isTenantAdmin: true, isPlatformAdmin: false });
    expect(await podeVerPainel()).toBe(true);
    h.autorizar.mockResolvedValueOnce({ isTenantAdmin: false, isPlatformAdmin: true });
    expect(await podeVerPainel()).toBe(true);
    h.autorizar.mockResolvedValueOnce({ isTenantAdmin: false, isPlatformAdmin: false });
    expect(await podeVerPainel()).toBe(false);
    h.autorizar.mockResolvedValueOnce(null);
    expect(await podeVerPainel()).toBe(false);
  });
});
