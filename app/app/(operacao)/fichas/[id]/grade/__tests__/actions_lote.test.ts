import { describe, it, expect, vi, beforeEach } from "vitest";

const updateFichaLote = vi.hoisted(() => vi.fn());
const revalidatePath = vi.hoisted(() => vi.fn());
const podeLigarEquipamentoLote = vi.hoisted(() => vi.fn());
const getFichaById = vi.hoisted(() => vi.fn());

vi.mock("@/lib/auth", () => ({
  requireUser: vi.fn().mockResolvedValue({ id: "u1" }),
  requireActiveObra: vi.fn().mockResolvedValue("obra-1"),
  podeEscrever: vi.fn().mockResolvedValue(true),
  podePreencherFicha: vi.fn().mockResolvedValue(true),
  podeLigarEquipamentoLote,
  requireObraDaFicha: vi.fn().mockResolvedValue("obra-1"),
  SO_CONSULTA: "so consulta",
}));
vi.mock("@/lib/ficha/queries", () => ({ updateFichaLote, updateFichaBody: vi.fn(), getFichaById }));
vi.mock("next/cache", () => ({ revalidatePath }));
vi.mock("@/lib/ficha/valores_projeto", () => ({ valoresDeProjetoDaFicha: vi.fn(), brutoDeProjetoDaFicha: vi.fn() }));
vi.mock("@/lib/ficha/gmm_leitura", () => ({ contextoGmm: vi.fn() }));
vi.mock("@/lib/ficha/traco", () => ({ updateFichaTraco: vi.fn() }));
vi.mock("@/lib/ficha/calculo", () => ({ calcularFicha: vi.fn() }));

import { updateFichaLoteAction } from "../actions";

const FICHA = "11111111-1111-1111-1111-111111111111";
const ANTES = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const DEPOIS = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

beforeEach(() => {
  updateFichaLote.mockReset().mockResolvedValue({ anterior: ANTES });
  revalidatePath.mockReset();
  getFichaById.mockReset().mockResolvedValue({ id: FICHA, criado_por: "u1" });
  podeLigarEquipamentoLote.mockReset().mockResolvedValue(true);
});

describe("updateFichaLoteAction — DECISÃO-373 (lote só na ficha que o laboratório abriu)", () => {
  it("ficha de colega: recusa e não grava", async () => {
    podeLigarEquipamentoLote.mockResolvedValue(false);
    const r = await updateFichaLoteAction(FICHA, DEPOIS);
    expect(r).toEqual({ ok: false, error: "O laboratório escolhe o lote só na ficha que ele abriu." });
    expect(updateFichaLote).not.toHaveBeenCalled();
    expect(podeLigarEquipamentoLote).toHaveBeenCalledWith("obra-1", expect.objectContaining({ criado_por: "u1" }), "u1");
  });

  it("ficha não encontrada: recusa", async () => {
    getFichaById.mockResolvedValue(null);
    const r = await updateFichaLoteAction(FICHA, DEPOIS);
    expect(r.ok).toBe(false);
    expect(updateFichaLote).not.toHaveBeenCalled();
  });
});

describe("updateFichaLoteAction — revalidação (S4.10)", () => {
  it("troca de lote revalida o lote novo, o anterior, /lotes e /fichas", async () => {
    const r = await updateFichaLoteAction(FICHA, DEPOIS);
    expect(r).toEqual({ ok: true });
    const paths = revalidatePath.mock.calls.map((c) => c[0]);
    expect(paths).toEqual(
      expect.arrayContaining([`/lotes/${DEPOIS}`, `/lotes/${ANTES}`, "/fichas", `/fichas/${FICHA}`])
    );
  });

  it("desligar (null) revalida só o lote anterior", async () => {
    await updateFichaLoteAction(FICHA, null);
    const paths = revalidatePath.mock.calls.map((c) => c[0]);
    expect(paths).toContain(`/lotes/${ANTES}`);
    expect(paths).not.toContain("/lotes/null");
  });

  it("erro do servidor não revalida", async () => {
    updateFichaLote.mockResolvedValue({ error: "x" });
    const r = await updateFichaLoteAction(FICHA, DEPOIS);
    expect(r).toEqual({ ok: false, error: "x" });
    expect(revalidatePath).not.toHaveBeenCalled();
  });
});
