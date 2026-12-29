import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * Laudo do testemunho: o testemunho é da concessão, e "ver relatórios" é por obra. O papel vale na concessão inteira, então
 * qualquer obra dela responde. Sem obra ou com erro, nega.
 */
const h = vi.hoisted(() => ({ rpc: vi.fn(), obra: { data: null as unknown, error: null as unknown }, eq: vi.fn() }));
vi.mock("@/lib/supabase-server", () => ({
  createServerClient: async () => ({
    rpc: h.rpc,
    from: () => {
      const c: Record<string, unknown> = {};
      for (const m of ["select", "limit", "order"]) c[m] = () => c;
      c.eq = (...a: unknown[]) => (h.eq(...a), c);
      c.maybeSingle = async () => h.obra;
      return c;
    },
  }),
}));
vi.mock("next/headers", () => ({ cookies: () => ({ get: () => undefined, set: () => {}, delete: () => {} }) }));
vi.mock("next/navigation", () => ({ redirect: vi.fn() }));

import { podeVerRelatoriosConcessao } from "../auth";

beforeEach(() => {
  vi.clearAllMocks();
  h.obra = { data: { id: "o1" }, error: null };
  h.rpc.mockResolvedValue({ data: true, error: null });
});

describe("podeVerRelatoriosConcessao", () => {
  it("pergunta por uma obra da concessão", async () => {
    expect(await podeVerRelatoriosConcessao("p1")).toBe(true);
    expect(h.eq).toHaveBeenCalledWith("projeto_id", "p1");
    expect(h.rpc).toHaveBeenCalledWith("pode_ver_relatorios", { p_obra: "o1" });
  });

  it("sem concessão, sem obra, com erro ou com o banco negando: nega", async () => {
    expect(await podeVerRelatoriosConcessao("")).toBe(false);
    h.obra = { data: null, error: null };
    expect(await podeVerRelatoriosConcessao("p1")).toBe(false);
    h.obra = { data: null, error: { message: "boom" } };
    expect(await podeVerRelatoriosConcessao("p1")).toBe(false);
    expect(h.rpc).not.toHaveBeenCalled();
    h.obra = { data: { id: "o1" }, error: null };
    h.rpc.mockResolvedValue({ data: false, error: null });
    expect(await podeVerRelatoriosConcessao("p1")).toBe(false);
  });
});
