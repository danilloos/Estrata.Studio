import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ pode: vi.fn(), criar: vi.fn(), revalidar: vi.fn() }));
vi.mock("@/lib/auth", () => ({ requireUser: vi.fn(), requireActiveObra: vi.fn().mockResolvedValue("obra-1"), podeConfirmarDensidade: h.pode }));
vi.mock("../queries", () => ({ createDensidadeObra: h.criar }));
vi.mock("next/cache", () => ({ revalidatePath: h.revalidar }));

import { confirmarDensidadeAction } from "../actions";

function form(over: Record<string, string> = {}): FormData {
  const fd = new FormData();
  for (const [k, v] of Object.entries({ material_id: "11111111-1111-4111-8111-111111111111", estado: "solto", valor_t_m3: "1,52", data: "2026-12-30", metodo: "balança", observacao: "", ...over })) fd.append(k, v);
  return fd;
}

beforeEach(() => {
  h.pode.mockReset().mockResolvedValue(true);
  h.criar.mockReset().mockResolvedValue({});
});

describe("confirmarDensidadeAction", () => {
  it("lê a vírgula decimal e grava na obra ativa", async () => {
    expect(await confirmarDensidadeAction(form())).toEqual({ ok: true });
    expect(h.criar).toHaveBeenCalledWith("obra-1", expect.objectContaining({ valor_t_m3: 1.52, estado: "solto" }));
  });

  it("quem não é gestor nem administrador é recusado antes de gravar", async () => {
    h.pode.mockResolvedValue(false);
    expect((await confirmarDensidadeAction(form()))?.ok).toBe(false);
    expect(h.criar).not.toHaveBeenCalled();
  });

  it("erro de campo aponta o campo", async () => {
    const r = await confirmarDensidadeAction(form({ valor_t_m3: "" }));
    expect(r).toMatchObject({ ok: false, fieldErrors: { valor_t_m3: expect.any(String) } });
  });
});
