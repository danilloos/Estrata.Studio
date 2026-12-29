import { describe, it, expect, vi, beforeEach } from "vitest";

const h = vi.hoisted(() => ({
  pode: vi.fn(),
  producao: vi.fn(),
  extrair: vi.fn(),
  fechar: vi.fn(),
  revalidar: vi.fn(),
  podeReabrir: vi.fn(),
  projeto: vi.fn(),
  reabrir: vi.fn(),
  marcar: vi.fn(),
}));

vi.mock("next/cache", () => ({ revalidatePath: h.revalidar }));
vi.mock("@/lib/auth", () => ({
  requireUser: async () => ({ id: "u1" }),
  podeEscreverSondagem: h.pode,
  podeReabrirTestemunho: h.podeReabrir,
  SO_CONSULTA: "Seu papel nesta concessão é só de consulta.",
}));
vi.mock("@/lib/testemunho/dados", () => ({
  salvarProducao: h.producao,
  marcarExtraido: h.extrair,
  registrarFechamento: h.fechar,
}));
vi.mock("@/lib/testemunho/reabertura", () => ({
  projetoDoTestemunho: h.projeto,
  reabrirTestemunho: h.reabrir,
}));

vi.mock("@/lib/testemunho/eventos", () => ({ marcarCamadaEnsaiar: h.marcar }));

import { marcarCamadaEnsaiarAction, marcarExtraidoAction, reabrirTestemunhoAction, registrarFechamentoAction, salvarProducaoAction } from "../testemunho_actions";

const ID = "3f2b8a52-6c1d-4a7e-9b1e-0a1b2c3d4e5f";

function form(campos: Record<string, string>): FormData {
  const f = new FormData();
  for (const [k, v] of Object.entries(campos)) f.set(k, v);
  return f;
}

beforeEach(() => {
  for (const m of Object.values(h)) m.mockReset();
  h.pode.mockResolvedValue(true);
  h.producao.mockResolvedValue({ ok: true });
  h.extrair.mockResolvedValue({ ok: true });
  h.fechar.mockResolvedValue({ ok: true });
  h.podeReabrir.mockResolvedValue(true);
  h.projeto.mockResolvedValue("p1");
  h.reabrir.mockResolvedValue({ ok: true });
  h.marcar.mockResolvedValue({ ok: true });
});

describe("marcarCamadaEnsaiarAction", () => {
  const CAMADA = "3f2b8a52-6c1d-4a7e-9b1e-0a1b2c3d4e60";

  it("marca com motivo aparado; volta a ensaiar aceita motivo em branco", async () => {
    expect(await marcarCamadaEnsaiarAction(ID, CAMADA, false, " fina demais ")).toEqual({ ok: true });
    expect(h.marcar).toHaveBeenCalledWith(CAMADA, false, "fina demais");
    expect(h.revalidar).toHaveBeenCalledWith(`/sondagens/${ID}`);
    expect(await marcarCamadaEnsaiarAction(ID, CAMADA, true, "")).toEqual({ ok: true });
    expect(h.marcar).toHaveBeenLastCalledWith(CAMADA, true, "");
  });

  it("sem motivo, sem permissão ou com id inválido: nada chega ao banco", async () => {
    expect((await marcarCamadaEnsaiarAction(ID, CAMADA, false, "  ")).error).toMatch(/motivo de não ensaiar/i);
    expect((await marcarCamadaEnsaiarAction(ID, "x", false, "m")).ok).toBe(false);
    h.pode.mockResolvedValue(false);
    expect((await marcarCamadaEnsaiarAction(ID, CAMADA, false, "m")).ok).toBe(false);
    expect(h.marcar).not.toHaveBeenCalled();
  });
});

describe("reabrirTestemunhoAction", () => {
  it("quem não pode reabrir na concessão do testemunho é recusado sem chamar o banco (mesma função da tela)", async () => {
    h.podeReabrir.mockResolvedValue(false);
    const r = await reabrirTestemunhoAction(ID, form({ motivo: "engano" }));
    expect(r).toEqual({ ok: false, error: "Só o gestor ou o administrador reabre um testemunho." });
    expect(h.podeReabrir).toHaveBeenCalledWith("p1");
    expect(h.reabrir).not.toHaveBeenCalled();
  });

  it("id que não é UUID: recusa antes de qualquer leitura", async () => {
    expect(await reabrirTestemunhoAction("abc", form({ motivo: "engano" }))).toEqual({ ok: false, error: "Testemunho não identificado." });
    expect(h.projeto).not.toHaveBeenCalled();
    expect(h.reabrir).not.toHaveBeenCalled();
  });

  it("testemunho que a sessão não enxerga: recusa sem revelar", async () => {
    h.projeto.mockResolvedValue(null);
    expect(await reabrirTestemunhoAction(ID, form({ motivo: "engano" }))).toEqual({ ok: false, error: "Testemunho não encontrado ou sem permissão." });
    expect(h.podeReabrir).not.toHaveBeenCalled();
    expect(h.reabrir).not.toHaveBeenCalled();
  });

  it("motivo em branco ou acima de 500 caracteres: recusa sem chamar o banco", async () => {
    const vazio = await reabrirTestemunhoAction(ID, form({ motivo: "   " }));
    expect(vazio.ok).toBe(false);
    expect(vazio.error).toMatch(/motivo da reabertura/i);
    expect((await reabrirTestemunhoAction(ID, form({ motivo: "x".repeat(501) }))).ok).toBe(false);
    expect((await reabrirTestemunhoAction(ID, form({}))).ok).toBe(false);
    expect(h.reabrir).not.toHaveBeenCalled();
  });

  it("repassa o motivo aparado e atualiza a página", async () => {
    expect(await reabrirTestemunhoAction(ID, form({ motivo: "  marcado por engano " }))).toEqual({ ok: true });
    expect(h.reabrir).toHaveBeenCalledWith(ID, "marcado por engano");
    expect(h.revalidar).toHaveBeenCalledWith(`/sondagens/${ID}`);
  });

  it("recusa do banco volta com a frase e sem atualizar a página", async () => {
    h.reabrir.mockResolvedValue({ ok: false, error: "Este testemunho está em um envio ao laboratório. Retire do envio antes de reabrir." });
    expect(await reabrirTestemunhoAction(ID, form({ motivo: "engano" }))).toEqual({
      ok: false,
      error: "Este testemunho está em um envio ao laboratório. Retire do envio antes de reabrir.",
    });
    expect(h.revalidar).not.toHaveBeenCalled();
  });
});

describe("ações do testemunho — permissão e id", () => {
  it.each([
    ["produção", () => salvarProducaoAction(ID, form({}))],
    ["extração", () => marcarExtraidoAction(ID, form({ quando: "2026-12-24T14:30" }))],
    ["fechamento", () => registrarFechamentoAction(ID, form({ quando: "2026-12-24T16:00", material: "CBUQ" }))],
  ])("%s: só consulta é recusado sem chamar o banco", async (_n, chamar) => {
    h.pode.mockResolvedValue(false);
    expect(await chamar()).toEqual({ ok: false, error: "Seu papel nesta concessão é só de consulta." });
    expect(h.producao).not.toHaveBeenCalled();
    expect(h.extrair).not.toHaveBeenCalled();
    expect(h.fechar).not.toHaveBeenCalled();
  });

  it("id que não é UUID: recusa", async () => {
    expect(await marcarExtraidoAction("abc", form({ quando: "2026-12-24T14:30" }))).toEqual({ ok: false, error: "Testemunho não identificado." });
    expect(h.extrair).not.toHaveBeenCalled();
  });
});

describe("ações do testemunho — repasse", () => {
  it("produção repassa os três campos e atualiza a página", async () => {
    const r = await salvarProducaoAction(ID, form({ data_camada: "2026-12-01", carga_nota_fiscal: "NF 10", traco_dosagem: "T1" }));
    expect(r).toEqual({ ok: true });
    expect(h.producao).toHaveBeenCalledWith(ID, { dataCamada: "2026-12-01", cargaNotaFiscal: "NF 10", tracoDosagem: "T1" });
    expect(h.revalidar).toHaveBeenCalledWith(`/sondagens/${ID}`);
  });
  it("extração repassa o horário local; erro do módulo volta sem atualizar a página", async () => {
    expect(await marcarExtraidoAction(ID, form({ quando: "2026-12-24T14:30" }))).toEqual({ ok: true });
    expect(h.extrair).toHaveBeenCalledWith(ID, "2026-12-24T14:30");
    h.extrair.mockResolvedValue({ ok: false, error: "Anexe a foto da pista antes de marcar como extraído." });
    h.revalidar.mockReset();
    expect(await marcarExtraidoAction(ID, form({ quando: "2026-12-24T14:30" }))).toEqual({ ok: false, error: "Anexe a foto da pista antes de marcar como extraído." });
    expect(h.revalidar).not.toHaveBeenCalled();
  });
  it("fechamento repassa horário e material; campo ausente vira texto vazio", async () => {
    expect(await registrarFechamentoAction(ID, form({ quando: "2026-12-24T16:00", material: "CBUQ" }))).toEqual({ ok: true });
    expect(h.fechar).toHaveBeenCalledWith(ID, "2026-12-24T16:00", "CBUQ");
    await registrarFechamentoAction(ID, form({}));
    expect(h.fechar).toHaveBeenLastCalledWith(ID, "", "");
  });
});
