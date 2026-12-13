import { describe, it, expect, vi } from "vitest";

/**
 * `listTenants` (página de clientes do superadmin): a contagem de usuários
 * não inclui contas canceladas — SPECS-Pavicycle.studio.md
 * §Conta-Cancelamento §4.
 */

const T1 = "11111111-1111-1111-1111-111111111111";
const filtrosIs: [string, unknown][] = [];

vi.mock("@/lib/supabase-server", () => ({
  createServerClient: () =>
    Promise.resolve({ rpc: () => Promise.resolve({ data: true, error: null }) }),
}));

vi.mock("@/lib/supabase-admin", () => ({
  createAdminClient: () => ({
    from: (table: string) => ({
      select: () => {
        if (table === "tenant") {
          return { order: () => Promise.resolve({ data: [{ id: T1, nome: "Cliente" }], error: null }) };
        }
        if (table === "app_user") {
          return {
            is: (col: string, val: unknown) => {
              filtrosIs.push([col, val]);
              return Promise.resolve({ data: [{ tenant_id: T1 }], error: null });
            },
          };
        }
        if (table === "projeto") return Promise.resolve({ data: [], error: null });
        throw new Error(`tabela inesperada: ${table}`);
      },
    }),
  }),
}));

vi.mock("@/lib/neon/usuarios", () => ({ estadosDeAuth: vi.fn() }));
vi.mock("@/lib/logger", () => ({ logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() } }));

import { listTenants } from "../queries";

describe("listTenants — contagem de usuários", () => {
  it("conta só contas não canceladas", async () => {
    const [t] = await listTenants();

    expect(filtrosIs).toEqual([["cancelada_em", null]]);
    expect(t.usuarios).toBe(1);
  });
});
