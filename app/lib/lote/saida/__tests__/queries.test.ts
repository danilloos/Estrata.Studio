import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * T-250: a usina é do cliente (sem obra própria). O nome da obra do card de
 * saída vem do LOTE, não de `usina.obra`.
 */

const h = vi.hoisted(() => ({
  selects: [] as { tabela: string; cols: string }[],
  respostas: {} as Record<string, { data: unknown; error: unknown }>,
  criarCard: vi.fn(),
  createFicha: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/logger", () => ({ logger: { warn: vi.fn(), error: vi.fn() } }));
vi.mock("@/lib/supabase-server", () => ({
  createServerClient: async () => ({
    from: (tabela: string) => {
      const chain: Record<string, unknown> = {
        select: (cols: string) => {
          h.selects.push({ tabela, cols });
          return chain;
        },
        eq: () => chain,
        maybeSingle: () => Promise.resolve(h.respostas[tabela]),
      };
      return chain;
    },
  }),
}));
vi.mock("@/lib/ficha/queries", () => ({ createFicha: h.createFicha }));
vi.mock("@/lib/tarefa/card_lote/queries", () => ({ criarCardSaidaLote: h.criarCard }));

import { dispararSaidaLoteAutomatica } from "../queries";

beforeEach(() => {
  vi.clearAllMocks();
  h.selects.length = 0;
  h.createFicha.mockResolvedValue({ ok: false, error: "x" });
  h.respostas = {
    lote_usinagem: {
      data: { id: "l1", ticket: "T-1", data_usinagem: "2026-12-01", rodovia: "BR-116", km: "km 10", usina_id: "u1", dosagem: { numero: "D1" }, obra: { nome: "Obra do Lote" } },
      error: null,
    },
    usina: { data: { id: "u1", nome: "Usina do Cliente", tecnico_responsavel_id: "t1" }, error: null },
  };
});

describe("dispararSaidaLoteAutomatica (usina do cliente)", () => {
  it("lê a obra no lote e não na usina", async () => {
    await dispararSaidaLoteAutomatica("l1", "obra-1", "user-1");
    const lote = h.selects.find((s) => s.tabela === "lote_usinagem")!;
    const usina = h.selects.find((s) => s.tabela === "usina")!;
    expect(lote.cols).toContain("obra:obra(nome)");
    expect(usina.cols).not.toContain("obra");
  });

  it("T-250.3b: lote novo (sem obra) usa o nome da obra onde está sendo liberado, não 'Obra' genérico", async () => {
    h.respostas.lote_usinagem = {
      data: { id: "l1", ticket: "USI03-20261201-001", data_usinagem: "2026-12-01", rodovia: "BR-116", km: "km 10", usina_id: "u1", dosagem: { numero: "D1" }, obra: null },
      error: null,
    };
    h.respostas.obra = { data: { nome: "Obra Ativa" }, error: null };
    // `lote_usinagem_id` da ficha é uuid.
    await dispararSaidaLoteAutomatica("22222222-2222-4222-8222-222222222222", "obra-1", "user-1");
    expect(h.createFicha).toHaveBeenCalledWith("obra-1", expect.objectContaining({ obra: "Obra Ativa" }));
  });

  it("cria o card de saída com o responsável da usina", async () => {
    await dispararSaidaLoteAutomatica("l1", "obra-1", "user-1");
    expect(h.criarCard).toHaveBeenCalledWith(
      expect.objectContaining({ obraId: "obra-1", loteId: "l1", responsavelId: "t1" })
    );
  });
});
