import { describe, it, expect, vi, beforeEach } from "vitest";

/** DECISÃO-474 item 4: o traço da ficha é escolhido na própria ficha. */
const updateFichaTraco = vi.hoisted(() => vi.fn());
const revalidatePath = vi.hoisted(() => vi.fn());
const podeLigar = vi.hoisted(() => vi.fn());
const podePreencher = vi.hoisted(() => vi.fn());

vi.mock("@/lib/auth", () => ({
  requireUser: vi.fn().mockResolvedValue({ id: "u1" }),
  podePreencherFicha: podePreencher,
  podeLigarEquipamentoLote: podeLigar,
  requireObraDaFicha: vi.fn().mockResolvedValue("obra-1"),
  SO_CONSULTA: "so consulta",
}));
vi.mock("@/lib/ficha/queries", () => ({
  updateFichaLote: vi.fn(),
  updateFichaBody: vi.fn(),
  getFichaById: vi.fn().mockResolvedValue({ id: "f", criado_por: "u1" }),
}));
vi.mock("next/cache", () => ({ revalidatePath }));
vi.mock("@/lib/ficha/valores_projeto", () => ({ valoresDeProjetoDaFicha: vi.fn(), brutoDeProjetoDaFicha: vi.fn() }));
vi.mock("@/lib/ficha/gmm_leitura", () => ({ contextoGmm: vi.fn() }));
vi.mock("@/lib/ficha/calculo", () => ({ calcularFicha: vi.fn() }));
vi.mock("@/lib/ficha/traco", () => ({ updateFichaTraco }));

import { updateFichaTracoAction } from "../actions";

const FICHA = "11111111-1111-1111-1111-111111111111";
const TRACO = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

beforeEach(() => {
  updateFichaTraco.mockReset().mockResolvedValue({ loteId: "l1" });
  revalidatePath.mockReset();
  podeLigar.mockReset().mockResolvedValue(true);
  podePreencher.mockReset().mockResolvedValue(true);
});

describe("updateFichaTracoAction", () => {
  it("grava, tira com null e revalida a ficha, a lista e o lote", async () => {
    expect(await updateFichaTracoAction(FICHA, TRACO)).toEqual({ ok: true });
    expect(updateFichaTraco).toHaveBeenCalledWith(FICHA, "obra-1", TRACO);
    expect(revalidatePath.mock.calls.map((c) => c[0])).toEqual(["/fichas", `/fichas/${FICHA}`, "/lotes/l1"]);
    await updateFichaTracoAction(FICHA, null);
    expect(updateFichaTraco).toHaveBeenLastCalledWith(FICHA, "obra-1", null);
  });
  it("só consulta, código inválido e ficha de colega do laboratório: recusa sem gravar", async () => {
    podePreencher.mockResolvedValueOnce(false);
    expect(await updateFichaTracoAction(FICHA, TRACO)).toEqual({ ok: false, error: "so consulta" });
    expect((await updateFichaTracoAction(FICHA, "x")).ok).toBe(false);
    podeLigar.mockResolvedValue(false);
    expect(await updateFichaTracoAction(FICHA, TRACO)).toEqual({ ok: false, error: "O laboratório escolhe a mistura só na ficha que ele abriu." });
    expect(updateFichaTraco).not.toHaveBeenCalled();
  });
  it("erro da gravação: devolve a frase e não revalida", async () => {
    updateFichaTraco.mockResolvedValue({ error: "x" });
    expect(await updateFichaTracoAction(FICHA, TRACO)).toEqual({ ok: false, error: "x" });
    expect(revalidatePath).not.toHaveBeenCalled();
  });
});
