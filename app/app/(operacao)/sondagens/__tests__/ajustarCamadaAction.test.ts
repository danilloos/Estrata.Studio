import { describe, it, expect, vi, beforeEach } from "vitest";

const h = vi.hoisted(() => ({ ajustar: vi.fn(), requireUser: vi.fn(), revalidate: vi.fn() }));

vi.mock("@/lib/logger", () => ({ logger: { info: vi.fn(), warn: vi.fn() } }));
vi.mock("next/cache", () => ({ revalidatePath: h.revalidate }));
vi.mock("@/lib/auth", () => ({ requireUser: h.requireUser, getActiveObraContext: async () => ({ projetoId: "p1" }), podeEscrever: async () => true, SO_CONSULTA: "so consulta" }));
vi.mock("@/lib/sondagem/queries", () => ({
  ajustarCamada: (id: string, patch: unknown) => h.ajustar(id, patch),
  conferirSondagem: vi.fn(),
  createSondagem: vi.fn(),
  excluirSondagem: vi.fn(),
  salvarCamadas: vi.fn(),
  salvarManobras: vi.fn(),
  salvarNa: vi.fn(),
  salvarSpt: vi.fn(),
  updateSondagem: vi.fn(),
}));

import { ajustarCamadaAction } from "../actions";

const CAMADA = "33333333-3333-4333-8333-333333333333";
const UNIDADE = "11111111-1111-4111-8111-111111111111";

beforeEach(() => {
  h.ajustar.mockReset();
  h.requireUser.mockReset().mockResolvedValue({ id: "u1" });
  h.revalidate.mockReset();
});

describe("ajustarCamadaAction", () => {
  it("valida, exige sessão, grava e revalida o perfil e o detalhe do furo", async () => {
    h.ajustar.mockResolvedValue({ ok: true, sondagemId: "s1", avisos: ["Sondagem voltou a rascunho: confira novamente."] });
    const r = await ajustarCamadaAction(CAMADA, { unidade_id: UNIDADE, lente: true });
    expect(h.requireUser).toHaveBeenCalled();
    expect(h.ajustar).toHaveBeenCalledWith(CAMADA, { unidade_id: UNIDADE, lente: true });
    expect(r).toEqual({ ok: true, id: CAMADA, avisos: ["Sondagem voltou a rascunho: confira novamente."] });
    expect(h.revalidate).toHaveBeenCalledWith("/sondagens/perfil");
    expect(h.revalidate).toHaveBeenCalledWith("/sondagens/s1");
  });

  it("aceita unidade null (não classificada)", async () => {
    h.ajustar.mockResolvedValue({ ok: true, sondagemId: "s1" });
    expect((await ajustarCamadaAction(CAMADA, { unidade_id: null, lente: false })).ok).toBe(true);
  });

  it.each([
    ["camada não-uuid", "abc", { unidade_id: null, lente: false }],
    ["unidade não-uuid", CAMADA, { unidade_id: "x", lente: false }],
    ["lente não booleana", CAMADA, { unidade_id: null, lente: "sim" }],
    ["patch ausente", CAMADA, undefined],
  ])("%s → recusa sem tocar no banco", async (_n, id, patch) => {
    const r = await ajustarCamadaAction(id as string, patch as never);
    expect(r.ok).toBe(false);
    expect(h.ajustar).not.toHaveBeenCalled();
  });

  it("erro da query volta como está (ex.: FK da concessão), sem revalidar", async () => {
    h.ajustar.mockResolvedValue({ ok: false, error: "Unidade geotécnica não pertence a esta concessão." });
    const r = await ajustarCamadaAction(CAMADA, { unidade_id: UNIDADE, lente: false });
    expect(r).toEqual({ ok: false, error: "Unidade geotécnica não pertence a esta concessão." });
    expect(h.revalidate).not.toHaveBeenCalled();
  });

  it("sem sessão: requireUser interrompe antes de gravar", async () => {
    h.requireUser.mockRejectedValue(new Error("NEXT_REDIRECT"));
    await expect(ajustarCamadaAction(CAMADA, { unidade_id: null, lente: false })).rejects.toThrow();
    expect(h.ajustar).not.toHaveBeenCalled();
  });
});
