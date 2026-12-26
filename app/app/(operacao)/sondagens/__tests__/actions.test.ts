import { describe, it, expect, vi, beforeEach } from "vitest";

const h = vi.hoisted(() => ({ conferir: vi.fn(), excluir: vi.fn(), info: vi.fn() }));

vi.mock("@/lib/logger", () => ({ logger: { info: h.info, warn: vi.fn() } }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/auth", () => ({ podeEscrever: vi.fn().mockResolvedValue(true), podeEscreverSondagem: vi.fn().mockResolvedValue(true), SO_CONSULTA: "so consulta", requireUser: async () => ({ id: "u1" }), getActiveObraContext: async () => ({ projetoId: "p1" }) }));
vi.mock("@/lib/sondagem/queries", () => ({
  conferirSondagem: (id: string) => h.conferir(id),
  createSondagem: vi.fn(),
  excluirSondagem: (id: string) => h.excluir(id),
  salvarCamadas: vi.fn(),
  salvarManobras: vi.fn(),
  salvarNa: vi.fn(),
  salvarSpt: vi.fn(),
  updateSondagem: vi.fn(),
}));

import { createSondagem } from "@/lib/sondagem/queries";
import { conferirSondagemAction, criarSondagemAction, excluirSondagemAction } from "../actions";

beforeEach(() => {
  h.conferir.mockReset();
  h.excluir.mockReset();
  h.info.mockReset();
});

describe("conferirSondagemAction", () => {
  it("recusa devolvendo os motivos como lista, sem o cliente ter de separar texto", async () => {
    const motivos = ["Anexe o PDF do boletim.", "Lacuna entre camadas: 1,00–2,00 m."];
    h.conferir.mockResolvedValue({ ok: false, motivos });
    const r = await conferirSondagemAction("s1");
    expect(r.ok).toBe(false);
    expect(r.motivos).toEqual(motivos);
    expect(r.error).toBe(motivos.join(" "));
  });

  it("aceita sem motivos", async () => {
    h.conferir.mockResolvedValue({ ok: true });
    expect(await conferirSondagemAction("s1")).toEqual({ ok: true, id: "s1" });
  });
});

describe("excluirSondagemAction — justificativa no log", () => {
  it("grava a justificativa (aparada) com o id no log da exclusão", async () => {
    h.excluir.mockResolvedValue({ ok: true });
    expect(await excluirSondagemAction("s1", "  duplicada  ")).toEqual({ ok: true });
    expect(h.info).toHaveBeenCalledWith(
      expect.objectContaining({ sondagemId: "s1", userId: "u1", justificativa: "duplicada" }),
      expect.stringContaining("excluída")
    );
  });

  it("sem justificativa continua valendo", async () => {
    h.excluir.mockResolvedValue({ ok: true });
    expect((await excluirSondagemAction("s1")).ok).toBe(true);
    expect(h.info).toHaveBeenCalledWith(expect.objectContaining({ sondagemId: "s1", justificativa: undefined }), expect.any(String));
  });

  it("justificativa acima de 500 caracteres é recusada sem excluir", async () => {
    const r = await excluirSondagemAction("s1", "x".repeat(501));
    expect(r.ok).toBe(false);
    expect(r.error).toMatch(/500/);
    expect(h.excluir).not.toHaveBeenCalled();
  });

  it("falha do servidor não registra exclusão no log", async () => {
    h.excluir.mockResolvedValue({ ok: false, error: "Sem permissão para esta operação." });
    const r = await excluirSondagemAction("s1", "motivo");
    expect(r).toEqual({ ok: false, error: "Sem permissão para esta operação." });
    expect(h.info).not.toHaveBeenCalled();
  });
});

describe("criarSondagemAction — testemunho", () => {
  const entrada = (codigo: string) => ({
    tipo: "testemunho", codigo, prof_final_m: "0,3", posicao: { modo: "latlng", lat: "-12", lng: "-41" },
  });

  it("sem código: aceita e devolve o código que o banco gerou (não o digitado)", async () => {
    vi.mocked(createSondagem).mockResolvedValue({ id: "s1", codigo: "CP-0042", avisos: [] });
    const r = await criarSondagemAction(entrada(""));
    expect(r).toMatchObject({ ok: true, id: "s1", codigo: "CP-0042" });
    expect(vi.mocked(createSondagem).mock.calls[0][1].codigo).toBeUndefined();
  });

  it("outro tipo sem código continua recusado, por campo", async () => {
    const r = await criarSondagemAction({ ...entrada(""), tipo: "spt" });
    expect(r.ok).toBe(false);
    expect(r.fieldErrors).toHaveProperty("codigo");
  });
});
