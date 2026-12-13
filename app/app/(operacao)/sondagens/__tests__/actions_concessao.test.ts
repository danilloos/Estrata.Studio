import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * T-281 J2 (DECISÃO-128): as actions que recebem o id de um furo julgam pela concessão DO FURO
 * (`podeEscreverSondagem`), não pela obra ativa (`podeEscrever`). Criar (chamada da lista) segue
 * pela obra ativa.
 */
const h = vi.hoisted(() => ({
  podeSondagem: vi.fn(),
  podeObraAtiva: vi.fn(),
  update: vi.fn(),
  create: vi.fn(),
  conferir: vi.fn(),
  excluir: vi.fn(),
  salvarCamadas: vi.fn(),
  anexar: vi.fn(),
  excluirAnexo: vi.fn(),
  anexoDe: vi.fn(),
}));

vi.mock("@/lib/logger", () => ({ logger: { info: vi.fn(), warn: vi.fn() } }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/auth", () => ({
  podeEscrever: (...a: unknown[]) => h.podeObraAtiva(...a),
  podeEscreverSondagem: (id: string) => h.podeSondagem(id),
  SO_CONSULTA: "so consulta",
  requireUser: async () => ({ id: "u1" }),
  getActiveObraContext: async () => ({ projetoId: "p1" }),
}));
vi.mock("@/lib/supabase-server", () => ({
  createServerClient: async () => ({
    from() {
      const b = { select: () => b, eq: () => b, maybeSingle: () => h.anexoDe() };
      return b;
    },
  }),
}));
vi.mock("@/lib/sondagem/queries", () => ({
  conferirSondagem: (id: string) => h.conferir(id),
  createSondagem: (...a: unknown[]) => h.create(...a),
  excluirSondagem: (id: string) => h.excluir(id),
  salvarCamadas: (...a: unknown[]) => h.salvarCamadas(...a),
  salvarManobras: vi.fn(),
  salvarNa: vi.fn(),
  salvarSpt: vi.fn(),
  salvarDcp: vi.fn(),
  updateSondagem: (...a: unknown[]) => h.update(...a),
  ajustarCamada: vi.fn(),
}));
vi.mock("@/lib/sondagem/anexo", () => ({
  anexarArquivoSondagem: (a: unknown) => h.anexar(a),
  excluirAnexoSondagem: (...a: unknown[]) => h.excluirAnexo(...a),
}));

import { conferirSondagemAction, criarSondagemAction, excluirSondagemAction, salvarCamadasAction, salvarSondagemAction } from "../actions";
import { anexarSondagemAction, excluirAnexoSondagemAction } from "../anexo_actions";

const SONDAGEM = "22222222-2222-4222-8222-222222222222";
const ANEXO = "44444444-4444-4444-8444-444444444444";

beforeEach(() => {
  for (const f of Object.values(h)) f.mockReset();
  h.podeObraAtiva.mockResolvedValue(false); // sem obra ativa (ou de outra concessão)
});

describe("actions por id de furo — vale a concessão do furo", () => {
  it("escritor da concessão edita mesmo sem obra ativa", async () => {
    h.podeSondagem.mockResolvedValue(true);
    h.conferir.mockResolvedValue({ ok: true });
    expect(await conferirSondagemAction(SONDAGEM)).toEqual({ ok: true, id: SONDAGEM });
    expect(h.podeSondagem).toHaveBeenCalledWith(SONDAGEM);
    expect(h.podeObraAtiva).not.toHaveBeenCalled();
  });

  it("leitor da concessão é barrado em conferir, salvar, camadas e excluir, sem tocar no banco", async () => {
    h.podeSondagem.mockResolvedValue(false);
    expect(await conferirSondagemAction(SONDAGEM)).toEqual({ ok: false, error: "so consulta" });
    expect(await salvarSondagemAction(SONDAGEM, {})).toEqual({ ok: false, error: "so consulta" });
    expect(await salvarCamadasAction(SONDAGEM, [])).toEqual({ ok: false, error: "so consulta" });
    expect(await excluirSondagemAction(SONDAGEM)).toEqual({ ok: false, error: "so consulta" });
    for (const f of [h.conferir, h.update, h.salvarCamadas, h.excluir]) expect(f).not.toHaveBeenCalled();
  });

  it("anexar usa a concessão do furo", async () => {
    h.podeSondagem.mockResolvedValue(false);
    const fd = new FormData();
    expect(await anexarSondagemAction(SONDAGEM, fd)).toEqual({ ok: false, error: "so consulta" });
    expect(h.anexar).not.toHaveBeenCalled();
  });

  it("excluir anexo julga pelo furo dono do anexo", async () => {
    h.anexoDe.mockResolvedValue({ data: { sondagem_id: SONDAGEM }, error: null });
    h.podeSondagem.mockResolvedValue(false);
    expect(await excluirAnexoSondagemAction(ANEXO)).toEqual({ ok: false, error: "so consulta" });
    expect(h.podeSondagem).toHaveBeenCalledWith(SONDAGEM);
    expect(h.excluirAnexo).not.toHaveBeenCalled();
  });

  it("excluir anexo que a RLS esconde nega", async () => {
    h.anexoDe.mockResolvedValue({ data: null, error: null });
    const r = await excluirAnexoSondagemAction(ANEXO);
    expect(r.ok).toBe(false);
    expect(h.excluirAnexo).not.toHaveBeenCalled();
  });
});

describe("criarSondagemAction — regra de hoje (obra ativa)", () => {
  it("sem escrita na obra ativa, nega", async () => {
    expect(await criarSondagemAction({})).toEqual({ ok: false, error: "so consulta" });
    expect(h.podeObraAtiva).toHaveBeenCalled();
    expect(h.podeSondagem).not.toHaveBeenCalled();
  });
});
