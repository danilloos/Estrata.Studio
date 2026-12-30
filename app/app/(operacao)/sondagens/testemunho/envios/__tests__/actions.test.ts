import { describe, it, expect, vi, beforeEach } from "vitest";

const h = vi.hoisted(() => ({
  podeEscrever: vi.fn(),
  podeCancelar: vi.fn(),
  contexto: vi.fn(),
  despachar: vi.fn(),
  retirar: vi.fn(),
  cancelar: vi.fn(),
  projetoDoEnvio: vi.fn(),
  revalidate: vi.fn(),
  requireUser: vi.fn(),
}));

vi.mock("@/lib/auth", () => ({
  requireUser: h.requireUser,
  getActiveObraContext: h.contexto,
  podeEscreverConcessao: h.podeEscrever,
  podeCancelarRemessa: h.podeCancelar,
  SO_CONSULTA: "Seu papel nesta obra é só de consulta.",
}));
vi.mock("@/lib/testemunho/envio", () => ({
  despacharEnvio: h.despachar,
  retirarDoEnvio: h.retirar,
  cancelarEnvio: h.cancelar,
  projetoDoEnvio: h.projetoDoEnvio,
}));
vi.mock("next/cache", () => ({ revalidatePath: h.revalidate }));

import { cancelarEnvioAction, despacharEnvioAction, retirarDoEnvioAction } from "../actions";

const ID = (n: number) => `00000000-0000-4000-8000-0000000000${String(n).padStart(2, "0")}`;
const DADOS = {
  laboratorioId: ID(1),
  data: "2026-01-20",
  transportadoPor: " João ",
  observacao: "",
  pecas: [{ sondagemId: ID(2), caixa: 1 }],
};

beforeEach(() => {
  vi.clearAllMocks();
  h.requireUser.mockResolvedValue({ id: "u1" });
  h.contexto.mockResolvedValue({ projetoId: "p1" });
  h.podeEscrever.mockResolvedValue(true);
  h.podeCancelar.mockResolvedValue(true);
  h.projetoDoEnvio.mockResolvedValue("p9");
  h.despachar.mockResolvedValue({ ok: true, id: "e1" });
  h.retirar.mockResolvedValue({ ok: true });
  h.cancelar.mockResolvedValue({ ok: true });
});

describe("despacharEnvioAction", () => {
  it("confere a sessão antes de tudo", async () => {
    h.requireUser.mockRejectedValue(new Error("NEXT_REDIRECT"));
    await expect(despacharEnvioAction(DADOS)).rejects.toThrow("NEXT_REDIRECT");
    expect(h.despachar).not.toHaveBeenCalled();
  });

  it("despacha na concessão da obra ativa, nunca na que o navegador mandar", async () => {
    expect(await despacharEnvioAction({ ...DADOS, projetoId: "p-alheio" })).toEqual({ ok: true, id: "e1" });
    expect(h.podeEscrever).toHaveBeenCalledWith("p1");
    expect(h.despachar).toHaveBeenCalledWith("p1", { ...DADOS, transportadoPor: "João" });
    expect(h.revalidate).toHaveBeenCalledWith("/sondagens/testemunho/envios", "layout");
  });

  it("dado faltando ou inválido volta no campo, sem chamar o banco", async () => {
    for (const [troca, campo] of [
      [{ laboratorioId: "" }, "laboratorioId"],
      [{ transportadoPor: "  " }, "transportadoPor"],
      [{ data: "2999-01-01" }, "data"],
      [{ data: "x" }, "data"],
      [{ pecas: [] }, "pecas"],
      [{ pecas: [{ sondagemId: ID(2), caixa: 51 }] }, "pecas"],
      [{ pecas: [{ sondagemId: ID(2), caixa: 1 }, { sondagemId: ID(2), caixa: 2 }] }, "pecas"],
    ] as const) {
      const r = await despacharEnvioAction({ ...DADOS, ...troca });
      expect(r).toMatchObject({ ok: false, fieldErrors: { [campo]: expect.any(String) } });
    }
    expect(h.despachar).not.toHaveBeenCalled();
  });

  it("quem só consulta e obra sem concessão são recusados", async () => {
    h.podeEscrever.mockResolvedValue(false);
    expect(await despacharEnvioAction(DADOS)).toEqual({ ok: false, error: expect.stringMatching(/consulta/) });
    h.contexto.mockResolvedValue({ projetoId: null });
    expect(await despacharEnvioAction(DADOS)).toEqual({ ok: false, error: expect.stringMatching(/concessão/) });
    expect(h.despachar).not.toHaveBeenCalled();
  });
});

describe("retirar e cancelar", () => {
  it("a permissão é conferida na concessão do próprio envio", async () => {
    expect(await retirarDoEnvioAction(ID(3), ID(2), " quebrou ")).toEqual({ ok: true });
    expect(h.podeCancelar).toHaveBeenCalledWith("p9");
    expect(h.retirar).toHaveBeenCalledWith(ID(3), ID(2), "quebrou");
    expect(await cancelarEnvioAction(ID(3), "engano")).toEqual({ ok: true });
    expect(h.cancelar).toHaveBeenCalledWith(ID(3), "engano");
  });

  it("sem papel, sem motivo ou envio que não aparece: recusa sem chamar o banco", async () => {
    h.podeCancelar.mockResolvedValue(false);
    expect(await cancelarEnvioAction(ID(3), "engano")).toEqual({ ok: false, error: expect.stringMatching(/gestor ou o administrador/) });
    h.podeCancelar.mockResolvedValue(true);
    expect((await retirarDoEnvioAction(ID(3), ID(2), "  ")).ok).toBe(false);
    expect((await cancelarEnvioAction("x", "engano")).ok).toBe(false);
    h.projetoDoEnvio.mockResolvedValue(null);
    expect((await cancelarEnvioAction(ID(3), "engano")).ok).toBe(false);
    expect(h.retirar).not.toHaveBeenCalled();
    expect(h.cancelar).not.toHaveBeenCalled();
  });
});
