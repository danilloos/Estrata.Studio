import { describe, it, expect, vi, beforeEach } from "vitest";

const h = vi.hoisted(() => ({
  rpc: vi.fn(),
  /** Resposta de cada tabela; a cadeia de filtros registra o que foi pedido. */
  respostas: {} as Record<string, { data: unknown; error: unknown }>,
  filtros: [] as { tabela: string; op: string; col: string; val: unknown }[],
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/logger", () => ({ logger: { warn: vi.fn(), error: vi.fn() } }));
vi.mock("@/lib/supabase-server", () => ({
  createServerClient: async () => ({
    rpc: h.rpc,
    from: (tabela: string) => {
      const c: Record<string, unknown> = {};
      const resp = () => h.respostas[tabela] ?? { data: [], error: null };
      for (const op of ["eq", "in"]) {
        c[op] = (col: string, val: unknown) => {
          h.filtros.push({ tabela, op, col, val });
          return c;
        };
      }
      for (const m of ["select", "order", "limit"]) c[m] = () => c;
      c.maybeSingle = async () => {
        const r = resp();
        return { data: Array.isArray(r.data) ? (r.data[0] ?? null) : r.data, error: r.error };
      };
      c.then = (ok: (v: unknown) => unknown, ko: (e: unknown) => unknown) => Promise.resolve(resp()).then(ok, ko);
      return c;
    },
  }),
}));

import { listarReaberturas, projetoDoTestemunho, reabrirTestemunho } from "../reabertura";

beforeEach(() => {
  h.rpc.mockReset();
  h.respostas = {};
  h.filtros = [];
});

describe("reabrirTestemunho", () => {
  it("chama a função do banco com a sondagem e o motivo", async () => {
    h.rpc.mockResolvedValue({ data: null, error: null });
    expect(await reabrirTestemunho("s1", "marcado por engano")).toEqual({ ok: true });
    expect(h.rpc).toHaveBeenCalledWith("testemunho_reabrir", { p_sondagem: "s1", p_motivo: "marcado por engano" });
  });

  it("recusa de papel (42501) vira a frase do gestor ou administrador", async () => {
    h.rpc.mockResolvedValue({ data: null, error: { code: "42501", message: "x" } });
    const r = await reabrirTestemunho("s1", "m");
    expect(r).toEqual({ ok: false, error: expect.stringMatching(/gestor ou o administrador/i) });
  });

  it("peça em remessa (23514 com a frase da remessa) manda retirar a peça da remessa primeiro", async () => {
    h.rpc.mockResolvedValue({
      data: null,
      error: { code: "23514", message: "Este testemunho tem peça em remessa. Retire a peça da remessa antes de reabrir." },
    });
    const r = await reabrirTestemunho("s1", "m");
    expect(r).toEqual({ ok: false, error: expect.stringMatching(/retire a peça da remessa/i) });
  });

  it("outra recusa de checagem (23514) não finge ser a da remessa", async () => {
    h.rpc.mockResolvedValue({ data: null, error: { code: "23514", message: "Este testemunho ainda não foi marcado como extraído." } });
    const r = await reabrirTestemunho("s1", "m");
    expect(r.ok).toBe(false);
    expect(r.ok ? "" : r.error).not.toMatch(/remessa/i);
    expect(r.ok ? "" : r.error).toMatch(/não está extraído|ainda não foi|motivo/i);
  });

  it("função que o banco não tem: frase própria; sessão vencida: pede para entrar de novo; resto: frase padrão", async () => {
    h.rpc.mockResolvedValue({ data: null, error: { code: "42883", message: "x" } });
    expect(await reabrirTestemunho("s1", "m")).toEqual({ ok: false, error: expect.stringMatching(/atualização do banco/i) });
    h.rpc.mockResolvedValue({ data: null, error: { code: "28000", message: "x" } });
    expect((await reabrirTestemunho("s1", "m")).ok).toBe(false);
    h.rpc.mockResolvedValue({ data: null, error: { code: "XX000", message: "boom" } });
    expect(await reabrirTestemunho("s1", "m")).toEqual({ ok: false, error: expect.stringMatching(/não foi possível reabrir/i) });
  });
});

describe("projetoDoTestemunho", () => {
  it("devolve a concessão lida pela sessão; sem linha ou com erro: null", async () => {
    h.respostas.sondagem = { data: { projeto_id: "p1", tipo: "testemunho" }, error: null };
    expect(await projetoDoTestemunho("s1")).toBe("p1");
    expect(h.filtros).toContainEqual({ tabela: "sondagem", op: "eq", col: "id", val: "s1" });
    h.respostas.sondagem = { data: null, error: null };
    expect(await projetoDoTestemunho("s1")).toBeNull();
    h.respostas.sondagem = { data: null, error: { message: "boom" } };
    expect(await projetoDoTestemunho("s1")).toBeNull();
  });

  it("sondagem de outro tipo não é testemunho: null", async () => {
    h.respostas.sondagem = { data: { projeto_id: "p1", tipo: "spt" }, error: null };
    expect(await projetoDoTestemunho("s1")).toBeNull();
  });
});

describe("listarReaberturas", () => {
  const LINHA = {
    id: "r1",
    reaberto_em: "2026-12-26T12:00:00+00:00",
    motivo: "marcado por engano",
    extraido_em_antigo: "2026-12-24T17:30:00+00:00",
    tapado_em_antigo: "2026-12-24T19:00:00+00:00",
    reaberto_por: "u1",
  };

  it("junta o nome de quem reabriu e devolve as mais novas primeiro", async () => {
    h.respostas.testemunho_reabertura = { data: [LINHA], error: null };
    h.respostas.app_user = { data: [{ id: "u1", nome: "Gestora Exemplo" }], error: null };
    const r = await listarReaberturas("s1");
    expect(r).toEqual({
      ok: true,
      linhas: [
        {
          id: "r1",
          reabertoEm: LINHA.reaberto_em,
          motivo: "marcado por engano",
          extraidoEmAntigo: LINHA.extraido_em_antigo,
          tapadoEmAntigo: LINHA.tapado_em_antigo,
          reabertoPor: "Gestora Exemplo",
        },
      ],
    });
    expect(h.filtros).toContainEqual({ tabela: "testemunho_reabertura", op: "eq", col: "sondagem_id", val: "s1" });
  });

  it("quem reabriu sem nome legível aparece como 'Usuário removido', nunca em branco", async () => {
    h.respostas.testemunho_reabertura = { data: [{ ...LINHA, reaberto_por: null }], error: null };
    const r = await listarReaberturas("s1");
    expect(r.ok && r.linhas[0].reabertoPor).toBe("Usuário removido");
  });

  it("leitura que falha é erro visível, nunca lista vazia", async () => {
    h.respostas.testemunho_reabertura = { data: null, error: { message: "boom" } };
    const r = await listarReaberturas("s1");
    expect(r).toEqual({ ok: false, error: expect.stringMatching(/histórico de reaberturas/i) });
  });

  it("sem reaberturas: lista vazia e ok", async () => {
    h.respostas.testemunho_reabertura = { data: [], error: null };
    expect(await listarReaberturas("s1")).toEqual({ ok: true, linhas: [] });
  });
});
