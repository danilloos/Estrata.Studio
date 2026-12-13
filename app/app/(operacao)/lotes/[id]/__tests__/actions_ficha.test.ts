import { describe, it, expect, vi, beforeEach } from "vitest";

const podeEscrever = vi.hoisted(() => vi.fn());
const criarFichaDoLote = vi.hoisted(() => vi.fn());
const revalidatePath = vi.hoisted(() => vi.fn());

vi.mock("@/lib/auth", () => ({
  requireUser: vi.fn().mockResolvedValue({ id: "u1" }),
  requireActiveObra: vi.fn().mockResolvedValue("obra-1"),
  podeEscrever,
  SO_CONSULTA: "so consulta",
}));
vi.mock("@/lib/lote/saida/queries", () => ({ criarFichaDoLote }));
vi.mock("next/cache", () => ({ revalidatePath }));

import { criarFichaDoLoteAction } from "../actions_ficha";

const LOTE = "22222222-2222-2222-2222-222222222222";

beforeEach(() => {
  podeEscrever.mockReset().mockResolvedValue(true);
  criarFichaDoLote.mockReset().mockResolvedValue({ ok: true, fichaId: "f1" });
  revalidatePath.mockReset();
});

describe("criarFichaDoLoteAction", () => {
  it("cria na obra ativa com a mesma permissão do cadastro de ficha", async () => {
    const r = await criarFichaDoLoteAction(LOTE, "FE20");
    expect(r).toEqual({ ok: true, fichaId: "f1" });
    expect(criarFichaDoLote).toHaveBeenCalledWith(LOTE, "obra-1", "FE20");
  });

  it("leitor (sem escrita) é recusado", async () => {
    podeEscrever.mockResolvedValue(false);
    const r = await criarFichaDoLoteAction(LOTE, "FE20");
    expect(r).toEqual({ ok: false, error: "so consulta" });
    expect(criarFichaDoLote).not.toHaveBeenCalled();
  });

  it("id de lote inválido é recusado", async () => {
    const r = await criarFichaDoLoteAction("x", "FE20");
    expect(r.ok).toBe(false);
    expect(criarFichaDoLote).not.toHaveBeenCalled();
  });
});
