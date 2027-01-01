import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ rpc: vi.fn(), revalidar: vi.fn() }));
vi.mock("@/lib/auth", () => ({ requireUser: vi.fn().mockResolvedValue({ id: "u" }) }));
vi.mock("@/lib/supabase-server", () => ({ createServerClient: async () => ({ rpc: h.rpc }) }));
vi.mock("next/cache", () => ({ revalidatePath: h.revalidar }));

import { cancelarRegistroAction } from "../actions";

const ID = "11111111-1111-4111-8111-111111111111";

beforeEach(() => {
  h.rpc.mockReset().mockResolvedValue({ error: null });
  h.revalidar.mockReset();
});

describe("cancelarRegistroAction", () => {
  it("manda tabela, id e motivo sem espaços sobrando e atualiza as telas do saldo", async () => {
    expect(await cancelarRegistroAction("fresagem_registro", ID, "  lançada em dobro ")).toEqual({ ok: true });
    expect(h.rpc).toHaveBeenCalledWith("cancelar_registro", { p_tabela: "fresagem_registro", p_id: ID, p_motivo: "lançada em dobro" });
    expect(h.revalidar.mock.calls.map(([r]) => r)).toEqual(["/fresagem", "/rap", "/usinas"]);
  });

  it("sem motivo ou com tabela fora da lista não chega ao banco", async () => {
    expect((await cancelarRegistroAction("jazida", ID, "   ")).error).toContain("Informe o motivo");
    expect((await cancelarRegistroAction("lote_usinagem" as never, ID, "x")).ok).toBe(false);
    expect(h.rpc).not.toHaveBeenCalled();
  });

  it.each([
    ["42501", "Só o administrador do cliente"],
    ["23505", "já foi cancelado"],
    ["23514", "tem fresagem, transferência ou lote"],
    ["P0002", "Atualize a página"],
  ])("recusa %s do banco vira frase", async (code, frase) => {
    h.rpc.mockResolvedValue({ error: { code, message: "x" } });
    const r = await cancelarRegistroAction("estoque_pilha", ID, "errada");
    expect(r.ok).toBe(false);
    expect(r.error).toContain(frase);
    expect(h.revalidar).not.toHaveBeenCalled();
  });
});
