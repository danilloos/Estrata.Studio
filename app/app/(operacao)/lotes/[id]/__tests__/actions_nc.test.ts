import { describe, it, expect, vi, beforeEach } from "vitest";

const m = vi.hoisted(() => ({
  podeGerirNc: vi.fn(),
  getLoteById: vi.fn(),
  calcularMediasLote: vi.fn(),
  abrirNcMediaLote: vi.fn(),
  revalidatePath: vi.fn(),
}));

vi.mock("@/lib/auth", () => ({
  requireUser: async () => ({ id: "user-1" }),
  requireActiveObra: async () => "obra-1",
  podeGerirNc: (o: unknown) => m.podeGerirNc(o),
}));
vi.mock("@/lib/lote/detalhe/queries", () => ({ getLoteById: (...a: unknown[]) => m.getLoteById(...a) }));
vi.mock("@/lib/lote/detalhe/media", () => ({ calcularMediasLote: (...a: unknown[]) => m.calcularMediasLote(...a) }));
vi.mock("@/lib/tarefa/nc/queries", () => ({ abrirNcMediaLote: (a: unknown) => m.abrirNcMediaLote(a) }));
vi.mock("next/cache", () => ({ revalidatePath: (p: string) => m.revalidatePath(p) }));

import { abrirNcMediaLoteAction } from "../actions_nc";

const LOTE = "44444444-4444-4444-8444-444444444444";
const reprovada = { status: "reprovado", detalhe: "Fora do critério" };

beforeEach(() => {
  vi.clearAllMocks();
  m.podeGerirNc.mockResolvedValue(true);
  m.getLoteById.mockResolvedValue({ id: LOTE, ticket: "045820" });
  m.calcularMediasLote.mockResolvedValue({
    medias: { teor: reprovada, espessura: { status: "aprovado", detalhe: "" } },
    leituraFalhou: false,
  });
  m.abrirNcMediaLote.mockResolvedValue({ ok: true, id: "t-1", jaExistia: false });
});

describe("abrirNcMediaLoteAction", () => {
  it("sem permissão de gerir NC: recusa e não abre", async () => {
    m.podeGerirNc.mockResolvedValue(false);
    const r = await abrirNcMediaLoteAction(LOTE, "teor");
    expect(r.ok).toBe(false);
    expect(m.podeGerirNc).toHaveBeenCalledWith("obra-1");
    expect(m.abrirNcMediaLote).not.toHaveBeenCalled();
  });

  it("média não reprovada: recusa (o navegador não manda o status)", async () => {
    const r = await abrirNcMediaLoteAction(LOTE, "espessura");
    expect(r.ok).toBe(false);
    expect(m.abrirNcMediaLote).not.toHaveBeenCalled();
  });

  it("erro ao ler as fichas: mensagem própria, não 'média não reprovada'", async () => {
    m.calcularMediasLote.mockResolvedValue({
      medias: { teor: { status: "nao_avaliado", detalhe: "" }, espessura: { status: "nao_avaliado", detalhe: "" } },
      leituraFalhou: true,
    });
    const r = await abrirNcMediaLoteAction(LOTE, "teor");
    expect(r).toEqual({ ok: false, error: "Não foi possível ler as fichas do lote; tente de novo." });
    expect(m.abrirNcMediaLote).not.toHaveBeenCalled();
  });

  it("parâmetro ou lote inválido: recusa", async () => {
    expect((await abrirNcMediaLoteAction(LOTE, "outro")).ok).toBe(false);
    expect((await abrirNcMediaLoteAction("x", "teor")).ok).toBe(false);
    m.getLoteById.mockResolvedValue(null);
    expect((await abrirNcMediaLoteAction(LOTE, "teor")).ok).toBe(false);
    expect(m.abrirNcMediaLote).not.toHaveBeenCalled();
  });

  it("abre a NC com ticket, parâmetro e detalhe e revalida o lote", async () => {
    const r = await abrirNcMediaLoteAction(LOTE, "teor");
    expect(r).toEqual({ ok: true, id: "t-1", jaExistia: false });
    expect(m.abrirNcMediaLote).toHaveBeenCalledWith({
      obraId: "obra-1",
      criadoPor: "user-1",
      loteId: LOTE,
      ticket: "045820",
      parametro: "teor",
      detalhe: "Fora do critério",
    });
    expect(m.revalidatePath).toHaveBeenCalledWith("/nc");
    expect(m.revalidatePath).toHaveBeenCalledWith(`/lotes/${LOTE}`);
  });

  it("segundo clique devolve a NC existente", async () => {
    m.abrirNcMediaLote.mockResolvedValue({ ok: true, id: "t-1", jaExistia: true });
    const r = await abrirNcMediaLoteAction(LOTE, "teor");
    expect(r).toEqual({ ok: true, id: "t-1", jaExistia: true });
  });
});
