import { describe, it, expect, vi, beforeEach } from "vitest";

/** `ligarEmpresa`: uma empresa por pessoa. A chave única do banco (23505) volta como frase clara, não como erro genérico. */
const h = vi.hoisted(() => ({ insertErro: null as { code: string; message: string } | null }));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/logger", () => ({ logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn() } }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => ({ id: "u1" }) }));
vi.mock("@/lib/tenant", () => ({ resolveTenantId: async () => "t1" }));
vi.mock("@/lib/supabase-server", () => ({
  createServerClient: async () => ({
    from: () => ({
      select: () => ({ eq: () => ({ limit: async () => ({ data: [], error: null }) }) }),
      insert: async () => ({ error: h.insertErro }),
    }),
  }),
}));

import { ligarEmpresa } from "../queries";

beforeEach(() => {
  h.insertErro = null;
});

describe("ligarEmpresa", () => {
  it("grava o vínculo novo", async () => {
    expect(await ligarEmpresa("p1", { tipo: "usina", id: "e1" })).toEqual({ ok: true });
  });

  it("chave única da pessoa (duas telas ao mesmo tempo): frase clara", async () => {
    h.insertErro = { code: "23505", message: "duplicate key value violates unique constraint" };
    const r = await ligarEmpresa("p1", { tipo: "usina", id: "e1" });
    expect(r.ok).toBe(false);
    expect(!r.ok && r.error).toMatch(/já está ligada a uma empresa/i);
  });
});
