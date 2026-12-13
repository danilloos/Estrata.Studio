import { describe, it, expect, vi, beforeEach } from "vitest";

const createFichaMock = vi.fn();
let tabelas: Record<string, unknown> = {};
const ors: string[] = [];
vi.mock("../escopo", () => ({
  filtroLotesDaObra: async (_s: unknown, obraId: string) => `obra_id.eq.${obraId},and(obra_id.is.null,usina_id.in.(u-1))`,
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/logger", () => ({ logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn() } }));
vi.mock("@/lib/supabase-server", () => ({
  createServerClient: async () => ({
    from: (t: string) => {
      const b: Record<string, unknown> = {
        select: () => b,
        eq: () => b,
        or: (f: string) => (ors.push(f), b),
        maybeSingle: () => Promise.resolve({ data: tabelas[t] ?? null, error: null }),
      };
      return b;
    },
  }),
}));
vi.mock("@/lib/ficha/queries", () => ({ createFicha: (...a: unknown[]) => createFichaMock(...a) }));
vi.mock("@/lib/tarefa/card_lote/queries", () => ({ criarCardSaidaLote: vi.fn() }));

import { criarFichaDoLote } from "../saida/queries";

const LOTE = "22222222-2222-2222-2222-222222222222";
const OBRA = "33333333-3333-3333-3333-333333333333";

beforeEach(() => {
  createFichaMock.mockReset().mockResolvedValue({ id: "ficha-nova" });
  tabelas = {
    lote_usinagem: { id: LOTE, rodovia: "BR-116", km: "km 10" },
    obra: { nome: "Obra Demo" },
  };
});

describe("criarFichaDoLote (T-227 S4.8)", () => {
  it("cria a ficha FE20 em rascunho ligada ao lote e à obra do lote", async () => {
    const r = await criarFichaDoLote(LOTE, OBRA, "FE20");
    expect(r).toEqual({ ok: true, fichaId: "ficha-nova" });
    expect(createFichaMock).toHaveBeenCalledWith(
      OBRA,
      expect.objectContaining({ fe_code: "FE20", lote_usinagem_id: LOTE, obra: "Obra Demo", rodovia: "BR-116" })
    );
  });

  it("T-250.3: o lote vale se for da obra OU de usina que atende a obra (lote novo, sem obra)", async () => {
    ors.length = 0;
    await criarFichaDoLote(LOTE, OBRA, "FE20");
    expect(ors).toEqual([`obra_id.eq.${OBRA},and(obra_id.is.null,usina_id.in.(u-1))`]);
  });

  it("FE18 não é oferecida pelo botão do lote", async () => {
    const r = await criarFichaDoLote(LOTE, OBRA, "FE18");
    expect(r.ok).toBe(false);
    expect(createFichaMock).not.toHaveBeenCalled();
  });

  it("lote que não é da obra: não cria", async () => {
    tabelas.lote_usinagem = null;
    const r = await criarFichaDoLote(LOTE, OBRA, "FE22");
    expect(r).toEqual({ ok: false, error: "Lote não encontrado nesta obra." });
    expect(createFichaMock).not.toHaveBeenCalled();
  });

  it("repassa o erro do createFicha", async () => {
    createFichaMock.mockResolvedValue({ error: "FE22 não está habilitada para esta obra." });
    const r = await criarFichaDoLote(LOTE, OBRA, "FE22");
    expect(r).toEqual({ ok: false, error: "FE22 não está habilitada para esta obra." });
  });
});
