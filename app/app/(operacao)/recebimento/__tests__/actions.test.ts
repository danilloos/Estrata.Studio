import { describe, it, expect, vi, beforeEach } from "vitest";

const h = vi.hoisted(() => ({
  requireUser: vi.fn(),
  podeReceber: vi.fn(),
  podeCancelar: vi.fn(),
  projetoDoEnvio: vi.fn(),
  registrar: vi.fn(),
  ciencia: vi.fn(),
  decidir: vi.fn(),
  revalidate: vi.fn(),
}));
vi.mock("@/lib/auth", () => ({
  requireUser: h.requireUser,
  podeReceberRemessa: h.podeReceber,
  podeCancelarRemessa: h.podeCancelar,
  SO_CONSULTA: "Seu papel nesta obra é só de consulta.",
}));
vi.mock("@/lib/testemunho/envio", () => ({ projetoDoEnvio: h.projetoDoEnvio }));
vi.mock("@/lib/testemunho/recebimento", () => ({ registrarRecebimento: h.registrar, darCiencia: h.ciencia }));
vi.mock("@/lib/testemunho/eventos", () => ({ decidirPeca: h.decidir }));
vi.mock("next/cache", () => ({ revalidatePath: h.revalidate }));

import { darCienciaAction, decidirPecaAction, registrarRecebimentoAction } from "../actions";

const ENVIO = "00000000-0000-4000-8000-0000000000e1";
const PECA = "00000000-0000-4000-8000-000000000051";
const form = (extra: Record<string, string | File> = {}) => {
  const f = new FormData();
  for (const [k, v] of Object.entries({ envioId: ENVIO, sondagemId: PECA, situacao: "integra", porQr: "true", ...extra })) f.set(k, v);
  return f;
};

beforeEach(() => {
  vi.clearAllMocks();
  h.requireUser.mockResolvedValue({ id: "u1" });
  h.podeReceber.mockResolvedValue(true);
  h.podeCancelar.mockResolvedValue(true);
  h.projetoDoEnvio.mockResolvedValue("p1");
  h.registrar.mockResolvedValue({ ok: true });
  h.ciencia.mockResolvedValue({ ok: true });
  h.decidir.mockResolvedValue({ ok: true });
});

describe("decidirPecaAction", () => {
  it("só gestor ou administrador da concessão do envio, com decisão da lista e motivo", async () => {
    expect(await decidirPecaAction(ENVIO, PECA, "ensaiar", "  dá para ensaiar ")).toEqual({ ok: true });
    expect(h.podeCancelar).toHaveBeenCalledWith("p1");
    expect(h.decidir).toHaveBeenCalledWith(PECA, "ensaiar", "dá para ensaiar");
    expect(h.revalidate).toHaveBeenCalledWith("/sondagens", "layout");
    h.decidir.mockClear();
    expect((await decidirPecaAction(ENVIO, PECA, "jogar_fora", "m")).ok).toBe(false);
    expect((await decidirPecaAction(ENVIO, PECA, "ensaiar", "  ")).ok).toBe(false);
    expect((await decidirPecaAction(ENVIO, PECA, "ensaiar", "x".repeat(501))).ok).toBe(false);
    h.podeCancelar.mockResolvedValue(false);
    expect((await decidirPecaAction(ENVIO, PECA, "ensaiar", "m")).ok).toBe(false);
    h.projetoDoEnvio.mockResolvedValue(null);
    expect((await decidirPecaAction(ENVIO, PECA, "ensaiar", "m")).ok).toBe(false);
    expect(h.decidir).not.toHaveBeenCalled();
  });
});

describe("registrarRecebimentoAction", () => {
  it("confere a sessão, a permissão na concessão do envio e grava", async () => {
    expect(await registrarRecebimentoAction(form({ observacao: "  borda lascada " }))).toEqual({ ok: true });
    expect(h.podeReceber).toHaveBeenCalledWith("p1");
    expect(h.registrar).toHaveBeenCalledWith("u1", expect.objectContaining({ situacao: "integra", porQr: true, observacao: "borda lascada", motivo: "" }), null);
    expect(h.revalidate).toHaveBeenCalledWith("/recebimento", "layout");
  });

  it("passa a foto só quando veio arquivo com conteúdo", async () => {
    await registrarRecebimentoAction(form({ situacao: "quebrada", porQr: "false", foto: new File(["x"], "a.jpg") }));
    expect(h.registrar).toHaveBeenCalledWith("u1", expect.objectContaining({ porQr: false }), expect.any(File));
    await registrarRecebimentoAction(form({ foto: new File([], "") }));
    expect(h.registrar).toHaveBeenLastCalledWith("u1", expect.anything(), null);
  });

  it("situação fora da lista, envio que não vê e papel que só consulta: nada é gravado", async () => {
    expect((await registrarRecebimentoAction(form({ situacao: "perdida" }))).ok).toBe(false);
    h.projetoDoEnvio.mockResolvedValue(null);
    expect((await registrarRecebimentoAction(form())).ok).toBe(false);
    h.projetoDoEnvio.mockResolvedValue("p1");
    h.podeReceber.mockResolvedValue(false);
    expect((await registrarRecebimentoAction(form())).ok).toBe(false);
    expect(h.registrar).not.toHaveBeenCalled();
  });
});

describe("darCienciaAction", () => {
  it("só gestor ou administrador da concessão do envio", async () => {
    expect(await darCienciaAction(ENVIO, PECA)).toEqual({ ok: true });
    expect(h.ciencia).toHaveBeenCalledWith(PECA);
    h.podeCancelar.mockResolvedValue(false);
    h.ciencia.mockClear();
    expect((await darCienciaAction(ENVIO, PECA)).ok).toBe(false);
    expect((await darCienciaAction("x", PECA)).ok).toBe(false);
    expect(h.ciencia).not.toHaveBeenCalled();
  });
});
