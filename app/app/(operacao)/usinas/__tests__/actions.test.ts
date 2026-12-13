import { describe, it, expect, vi, beforeEach } from "vitest";

const h = vi.hoisted(() => ({
  podeGerirUsina: vi.fn(),
  createUsina: vi.fn(),
  updateUsina: vi.fn(),
  ligarUsinaObra: vi.fn(),
  getUsinaById: vi.fn(),
}));

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/auth", () => ({
  requireActiveObra: async () => "obra-1",
  podeGerirUsina: h.podeGerirUsina,
}));
vi.mock("@/lib/usina/queries", () => ({
  createUsina: h.createUsina,
  updateUsina: h.updateUsina,
  ligarUsinaObra: h.ligarUsinaObra,
  getUsinaById: h.getUsinaById,
}));

import { createUsinaAction, updateUsinaAction, ligarUsinaAction } from "../actions";

function form(campos: Record<string, string>): FormData {
  const fd = new FormData();
  for (const [k, v] of Object.entries(campos)) fd.set(k, v);
  return fd;
}

beforeEach(() => {
  vi.clearAllMocks();
  h.podeGerirUsina.mockResolvedValue(true);
  h.createUsina.mockResolvedValue({ id: "u-1" });
  h.updateUsina.mockResolvedValue({ ok: true });
  h.ligarUsinaObra.mockResolvedValue({ ok: true });
  h.getUsinaById.mockResolvedValue({ id: "u-1", nome: "Usina", codigo: null });
});

describe("actions de usina usam podeGerirUsina (SEC-5.4)", () => {
  it("criar: quem não gere usina é recusado antes de gravar", async () => {
    h.podeGerirUsina.mockResolvedValue(false);
    const r = await createUsinaAction(null, form({ nome: "Usina Nova", codigo: "NOV01" }));
    expect(r).toMatchObject({ ok: false });
    expect(h.createUsina).not.toHaveBeenCalled();
  });

  it("editar: quem não gere usina é recusado antes de gravar", async () => {
    h.podeGerirUsina.mockResolvedValue(false);
    const r = await updateUsinaAction(null, form({ id: "u-1", nome: "Usina" }));
    expect(r).toMatchObject({ ok: false });
    expect(h.updateUsina).not.toHaveBeenCalled();
  });

  it("ligar: quem não gere usina é recusado antes de gravar", async () => {
    h.podeGerirUsina.mockResolvedValue(false);
    const r = await ligarUsinaAction("u-1");
    expect(r).toMatchObject({ ok: false });
    expect(h.ligarUsinaObra).not.toHaveBeenCalled();
  });

  it("criar com código grava", async () => {
    const r = await createUsinaAction(null, form({ nome: "Usina Nova", codigo: "nov01" }));
    expect(r).toEqual({ ok: true, id: "u-1" });
    expect(h.createUsina).toHaveBeenCalledWith("obra-1", expect.objectContaining({ codigo: "NOV01" }), null);
  });

  it("criar sem código é recusado (campo codigo)", async () => {
    const r = await createUsinaAction(null, form({ nome: "Usina Nova" }));
    expect(r).toMatchObject({ ok: false, fieldErrors: { codigo: expect.any(String) } });
    expect(h.createUsina).not.toHaveBeenCalled();
  });
});

describe("editar usina (código: regra no banco, sem pré-leitura)", () => {
  it("código novo válido: grava normalizado", async () => {
    const r = await updateUsinaAction(null, form({ id: "u-1", nome: "Usina", codigo: "usi02" }));
    expect(r).toEqual({ ok: true, id: "u-1" });
    expect(h.updateUsina).toHaveBeenCalledWith("u-1", "obra-1", expect.objectContaining({ codigo: "USI02" }), null);
  });

  it("código vazio vai ao banco, que recusa se a usina já tinha código; a frase volta ao usuário", async () => {
    h.updateUsina.mockResolvedValue({ ok: false, error: "Código inválido: ... não pode ser apagado." });
    const r = await updateUsinaAction(null, form({ id: "u-1", nome: "Usina", codigo: "" }));
    expect(r).toEqual({ ok: false, error: "Código inválido: ... não pode ser apagado." });
    expect(h.getUsinaById).not.toHaveBeenCalled();
  });
});
