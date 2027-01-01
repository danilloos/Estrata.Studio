import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ rpc: {} as Record<string, unknown> }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase-server", () => ({
  createServerClient: async () => ({
    rpc: async (nome: string) => ({ data: h.rpc[nome] ?? false, error: null }),
    auth: { getUser: async () => ({ data: { user: { id: "eu" } }, error: null }) },
  }),
}));

import { podeConfirmarDensidade, quemCancela } from "../auth";

beforeEach(() => {
  h.rpc = {};
});

describe("quemCancela", () => {
  it("administrador e gestor cancelam o de qualquer um", async () => {
    for (const regra of ["is_tenant_admin", "user_is_gestor_for_obra"]) {
      h.rpc = { [regra]: true };
      expect((await quemCancela("obra-1"))("outro")).toBe(true);
    }
  });
  it("operador cancela só o que lançou, e só enquanto escreve na obra", async () => {
    h.rpc = { pode_escrever_obra: true };
    const pode = await quemCancela("obra-1");
    expect(pode("eu")).toBe(true);
    expect(pode("outro")).toBe(false);
    expect(pode(null)).toBe(false);
    h.rpc = {};
    expect((await quemCancela("obra-1"))("eu")).toBe(false);
  });
});

describe("podeConfirmarDensidade", () => {
  it("gestor da obra confirma; operador não", async () => {
    h.rpc = { gestor_obra_ids: ["obra-1"] };
    expect(await podeConfirmarDensidade("obra-1")).toBe(true);
    expect(await podeConfirmarDensidade("obra-2")).toBe(false);
    h.rpc = { pode_escrever_obra: true };
    expect(await podeConfirmarDensidade("obra-1")).toBe(false);
  });
});
