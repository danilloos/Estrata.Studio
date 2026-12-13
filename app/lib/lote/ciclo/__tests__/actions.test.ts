import { describe, it, expect, vi, beforeEach } from "vitest";

const h = vi.hoisted(() => ({
  podeAbrirLote: vi.fn(),
  podeReabrirLote: vi.fn(),
  abrirLote: vi.fn(),
  fecharLote: vi.fn(),
  reabrirLote: vi.fn(),
  revalidatePath: vi.fn(),
}));

vi.mock("next/cache", () => ({ revalidatePath: h.revalidatePath }));
vi.mock("@/lib/auth", () => ({
  requireUser: async () => ({ id: "user-1" }),
  podeAbrirLote: h.podeAbrirLote,
  podeReabrirLote: h.podeReabrirLote,
}));
vi.mock("../queries", () => ({
  abrirLote: h.abrirLote,
  fecharLote: h.fecharLote,
  reabrirLote: h.reabrirLote,
}));

import { abrirLoteAction, fecharLoteAction, reabrirLoteAction } from "../actions";

const USINA = "11111111-1111-4111-8111-111111111111";
const DOSAGEM = "22222222-2222-4222-8222-222222222222";
const LOTE = "33333333-3333-4333-8333-333333333333";

beforeEach(() => {
  vi.clearAllMocks();
  h.podeAbrirLote.mockResolvedValue(true);
  h.podeReabrirLote.mockResolvedValue(true);
  h.abrirLote.mockResolvedValue({ id: LOTE, codigo: "USI03-20261130-001" });
  h.fecharLote.mockResolvedValue({ ok: true });
  h.reabrirLote.mockResolvedValue({ ok: true });
});

describe("abrirLoteAction", () => {
  it("quem não pode abrir é recusado antes de gravar (mesma função do botão, por usina)", async () => {
    h.podeAbrirLote.mockResolvedValue(false);
    const r = await abrirLoteAction({ usina_id: USINA, dosagem_id: DOSAGEM });
    expect(r).toMatchObject({ ok: false });
    expect(h.podeAbrirLote).toHaveBeenCalledWith(USINA);
    expect(h.abrirLote).not.toHaveBeenCalled();
  });

  it("traço ausente ou data inválida: erro e nada gravado", async () => {
    expect(await abrirLoteAction({ usina_id: USINA, dosagem_id: "" })).toMatchObject({ ok: false });
    expect(await abrirLoteAction({ usina_id: USINA, dosagem_id: DOSAGEM, data: "30/11/2026" })).toMatchObject({ ok: false });
    expect(h.abrirLote).not.toHaveBeenCalled();
  });

  it("abre, devolve o código e atualiza a tela da usina e a lista", async () => {
    const r = await abrirLoteAction({ usina_id: USINA, dosagem_id: DOSAGEM, data: "2026-11-30" });
    expect(r).toEqual({ ok: true, id: LOTE, codigo: "USI03-20261130-001" });
    expect(h.abrirLote).toHaveBeenCalledWith({ usina_id: USINA, dosagem_id: DOSAGEM, data: "2026-11-30" });
    expect(h.revalidatePath).toHaveBeenCalledWith(`/usinas/${USINA}`);
    expect(h.revalidatePath).toHaveBeenCalledWith("/lotes");
  });

  it("data vazia vira 'hoje' (sem data)", async () => {
    await abrirLoteAction({ usina_id: USINA, dosagem_id: DOSAGEM, data: "" });
    expect(h.abrirLote).toHaveBeenCalledWith({ usina_id: USINA, dosagem_id: DOSAGEM, data: undefined });
  });

  it("erro do banco volta ao usuário", async () => {
    h.abrirLote.mockResolvedValue({ error: "Já existe lote aberto deste traço nesta usina. Feche-o antes de abrir outro." });
    expect(await abrirLoteAction({ usina_id: USINA, dosagem_id: DOSAGEM })).toEqual({
      ok: false,
      error: "Já existe lote aberto deste traço nesta usina. Feche-o antes de abrir outro.",
    });
  });
});

describe("fecharLoteAction", () => {
  it("sem permissão: recusa", async () => {
    h.podeAbrirLote.mockResolvedValue(false);
    expect(await fecharLoteAction(USINA, LOTE)).toMatchObject({ ok: false });
    expect(h.fecharLote).not.toHaveBeenCalled();
  });

  it("fecha e atualiza as telas", async () => {
    expect(await fecharLoteAction(USINA, LOTE)).toEqual({ ok: true });
    expect(h.fecharLote).toHaveBeenCalledWith(LOTE);
    expect(h.revalidatePath).toHaveBeenCalledWith(`/usinas/${USINA}`);
  });

  it("lote inválido não chama o banco", async () => {
    expect(await fecharLoteAction(USINA, "x")).toMatchObject({ ok: false });
    expect(h.fecharLote).not.toHaveBeenCalled();
  });
});

describe("reabrirLoteAction", () => {
  it("só quem pode reabrir (admin ou gestor): fiscal é recusado", async () => {
    h.podeReabrirLote.mockResolvedValue(false);
    expect(await reabrirLoteAction(USINA, LOTE, "motivo")).toMatchObject({ ok: false });
    expect(h.podeReabrirLote).toHaveBeenCalledWith(USINA);
    expect(h.reabrirLote).not.toHaveBeenCalled();
  });

  it("justificativa vazia: erro e nada gravado", async () => {
    expect(await reabrirLoteAction(USINA, LOTE, "   ")).toMatchObject({ ok: false, error: expect.stringMatching(/justificativa/i) });
    expect(h.reabrirLote).not.toHaveBeenCalled();
  });

  it("reabre com a justificativa aparada e atualiza as telas", async () => {
    expect(await reabrirLoteAction(USINA, LOTE, "  Faltou lançar uma carga ")).toEqual({ ok: true });
    expect(h.reabrirLote).toHaveBeenCalledWith(LOTE, "Faltou lançar uma carga");
    expect(h.revalidatePath).toHaveBeenCalledWith(`/usinas/${USINA}`);
  });
});
