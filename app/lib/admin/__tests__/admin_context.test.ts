import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * T-209 (SPECS §Master-Admin F1): com o cliente assumido a RLS esconde a linha
 * `app_user` do Master Admin. O contexto precisa vir de `platform_contexto()`,
 * senão a faixa de "voltar" some e o papel de admin se perde.
 */

const USER_ID = "22222222-2222-2222-2222-222222222222";

const rpcMock = vi.fn();

vi.mock("@/lib/auth", () => ({
  requireUser: () => Promise.resolve({ id: USER_ID, email: "master@vdc.test" }),
}));

vi.mock("@/lib/supabase-server", () => ({
  createServerClient: () =>
    Promise.resolve({
      rpc: (nome: string) => rpcMock(nome),
      from: (tabela: string) => {
        if (tabela === "app_user") {
          // linha própria escondida pela RLS durante a assunção
          return { select: () => ({ eq: () => ({ maybeSingle: () => Promise.resolve({ data: null, error: null }) }) }) };
        }
        if (tabela === "tenant") {
          return {
            select: () => ({
              maybeSingle: () =>
                Promise.resolve({
                  data: { id: "c1", nome: "Concessionária Exemplo", slug: "116", cor_acento: null },
                  error: null,
                }),
            }),
          };
        }
        throw new Error(`tabela inesperada: ${tabela}`);
      },
    }),
}));

vi.mock("@/lib/supabase-admin", () => ({ createAdminClient: () => ({}) }));
vi.mock("@/lib/neon/usuarios", () => ({ estadosDeAuth: vi.fn() }));
vi.mock("@/lib/logger", () => ({ logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() } }));
vi.mock("next/navigation", () => ({ redirect: vi.fn() }));

import { getAdminContext } from "../queries";

const CTX = {
  is_platform_admin: true,
  usuario_nome: "Ana",
  origem_id: "o1",
  origem_nome: "VDC",
  ativo_id: "c1",
  ativo_nome: "Concessionária Exemplo",
  assumindo: true,
  ultimo_id: "c1",
};

describe("getAdminContext — Master Admin assumindo um cliente", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    rpcMock.mockImplementation((nome: string) => {
      if (nome === "platform_contexto") return Promise.resolve({ data: [CTX], error: null });
      if (nome === "is_tenant_admin") return Promise.resolve({ data: true, error: null });
      if (nome === "is_platform_admin") return Promise.resolve({ data: true, error: null });
      return Promise.resolve({ data: null, error: null });
    });
  });

  it("acha o cliente de origem mesmo sem a linha app_user e é admin do cliente", async () => {
    const ctx = await getAdminContext();
    expect(ctx?.impersonandoDe).toEqual({ id: "o1", nome: "VDC" });
    expect(ctx?.isPlatformAdmin).toBe(true);
    expect(ctx?.isTenantAdmin).toBe(true);
    expect(ctx?.tenantId).toBe("c1");
  });

  it("sem cliente assumido não há impersonandoDe", async () => {
    rpcMock.mockImplementation((nome: string) =>
      nome === "platform_contexto"
        ? Promise.resolve({ data: [{ ...CTX, assumindo: false, ativo_id: "o1" }], error: null })
        : Promise.resolve({ data: true, error: null }),
    );
    expect((await getAdminContext())?.impersonandoDe).toBeNull();
  });
});
