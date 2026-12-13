import { describe, it, expect, vi, beforeEach } from "vitest";

const h = vi.hoisted(() => ({ calls: [] as Record<string, unknown>[], resposta: vi.fn(), warn: vi.fn() }));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/logger", () => ({ logger: { warn: h.warn, error: vi.fn() } }));
vi.mock("@/lib/supabase-server", () => ({
  createServerClient: () =>
    Promise.resolve({
      from: (t: string) => ({
        select: (cols: string, opts: unknown) => {
          const q: Record<string, unknown> = { t, cols, opts };
          const chain = {
            eq: (c: string, v: unknown) => { q[c] = v; return chain; },
            in: (c: string, v: unknown) => { q[c] = v; return chain; },
            is: (c: string, v: unknown) => { q[`is:${c}`] = v; return chain; },
            then: (ok: (r: unknown) => unknown, ko: (e: unknown) => unknown) => {
              h.calls.push(q);
              return Promise.resolve(h.resposta(q)).then(ok, ko);
            },
          };
          return chain;
        },
      }),
    }),
}));

import { carregarContagemFichas } from "../painel_queries";

beforeEach(() => {
  vi.clearAllMocks();
  h.calls.length = 0;
});

describe("T-210 carregarContagemFichas", () => {
  it("conta total, reprovadas e abertas por concessão, sem trazer linhas", async () => {
    h.resposta.mockImplementation((q: Record<string, unknown>) => {
      if (q.status === "reprovado") return { count: 2, error: null };
      if (Array.isArray(q.status)) return { count: 5, error: null };
      return { count: q["obra.projeto_id"] === "p1" ? 30 : 4, error: null };
    });
    const r = await carregarContagemFichas(["p1", "p2"]);
    expect(r).toEqual([
      { projeto_id: "p1", total: 30, reprovadas: 2, abertas: 5 },
      { projeto_id: "p2", total: 4, reprovadas: 2, abertas: 5 },
    ]);
    expect(h.calls).toHaveLength(6);
    for (const q of h.calls) {
      expect(q.t).toBe("ficha_en_saio");
      expect(q.cols).toBe("id, obra!inner(projeto_id)");
      expect(q.opts).toEqual({ count: "exact", head: true });
      expect(q["is:excluido_em"]).toBeNull();
    }
  });

  it("qualquer falha: null (a tela avisa) e log", async () => {
    h.resposta.mockReturnValue({ count: null, error: { message: "x" } });
    expect(await carregarContagemFichas(["p1"])).toBeNull();
    expect(h.warn).toHaveBeenCalled();
  });

  it("sem concessões: lista vazia sem consultar", async () => {
    expect(await carregarContagemFichas([])).toEqual([]);
    expect(h.calls).toHaveLength(0);
  });
});
