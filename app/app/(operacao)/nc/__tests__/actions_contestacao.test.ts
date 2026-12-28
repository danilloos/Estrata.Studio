import { beforeEach, describe, expect, it, vi } from "vitest";
import { contestarNcAction, linhaDoTempoNcAction, responderContestacaoNcAction } from "../actions";

const h = vi.hoisted(() => ({
  getNc: vi.fn(),
  podeContestarNc: vi.fn(),
  podeGerirNc: vi.fn(),
  podeEscrever: vi.fn(),
  podeVerRelatorios: vi.fn(),
  contestarNc: vi.fn(),
  responderContestacaoNc: vi.fn(),
  listContestacoesNc: vi.fn(),
  linhaDoTempoNc: vi.fn(),
  revalidatePath: vi.fn(),
}));

vi.mock("@/lib/auth", () => ({
  SO_CONSULTA: "so consulta",
  requireUser: vi.fn().mockResolvedValue({ id: "u1" }),
  requireActiveObra: vi.fn(),
  podeMoverNc: vi.fn(),
  podeEscrever: h.podeEscrever,
  podeGerirNc: h.podeGerirNc,
  podeContestarNc: h.podeContestarNc,
  podeVerRelatorios: h.podeVerRelatorios,
}));
vi.mock("@/lib/tarefa/nc/queries", () => ({
  getNc: h.getNc,
  contestarNc: h.contestarNc,
  responderContestacaoNc: h.responderContestacaoNc,
  listContestacoesNc: h.listContestacoesNc,
  linhaDoTempoNc: h.linhaDoTempoNc,
}));
vi.mock("@/lib/ficha/queries", () => ({}));
vi.mock("@/lib/tarefa/queries", () => ({}));
vi.mock("@/lib/tarefa/anexo/queries", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: h.revalidatePath }));

const ID = "11111111-1111-4111-8111-111111111111";
const PEDIDO = "22222222-2222-4222-8222-222222222222";

beforeEach(() => {
  h.getNc.mockReset().mockResolvedValue({ id: ID, obra_id: "o1", etapa_nc: "encerrada" });
  for (const f of [h.podeContestarNc, h.podeGerirNc, h.podeEscrever, h.podeVerRelatorios]) f.mockReset().mockResolvedValue(true);
  h.contestarNc.mockReset().mockResolvedValue({ ok: true });
  h.responderContestacaoNc.mockReset().mockResolvedValue({ ok: true });
  h.listContestacoesNc.mockReset().mockResolvedValue(new Map([[ID, [{ id: PEDIDO, decisao: "pendente", feito_por: "l1" }]]]));
  h.linhaDoTempoNc.mockReset().mockResolvedValue({ ok: true, itens: [] });
  h.revalidatePath.mockReset();
});

describe("contestarNcAction", () => {
  it("vale também em NC encerrada e leva o texto sem espaços sobrando", async () => {
    expect(await contestarNcAction(ID, "  O reparo soltou. ")).toEqual({ ok: true, id: ID });
    expect(h.contestarNc).toHaveBeenCalledWith({ tarefaId: ID, texto: "O reparo soltou.", autorId: "u1" });
    expect(h.revalidatePath).toHaveBeenCalledWith("/nc");
  });
  it("quem não pode contestar, texto vazio e texto longo demais não chegam ao banco", async () => {
    h.podeContestarNc.mockResolvedValue(false);
    expect(await contestarNcAction(ID, "x")).toMatchObject({ ok: false });
    h.podeContestarNc.mockResolvedValue(true);
    expect(await contestarNcAction(ID, "   ")).toMatchObject({ ok: false, fieldErrors: { texto: expect.any(String) } });
    expect(await contestarNcAction(ID, "x".repeat(2001))).toMatchObject({ ok: false, fieldErrors: { texto: expect.stringMatching(/2000/) } });
    expect(await contestarNcAction("x", "x")).toMatchObject({ ok: false });
    h.getNc.mockResolvedValue(null);
    expect(await contestarNcAction(ID, "x")).toMatchObject({ ok: false });
    expect(h.contestarNc).not.toHaveBeenCalled();
  });
});

describe("responderContestacaoNcAction", () => {
  it("o gestor responde em NC encerrada; as listas que mudam são recarregadas", async () => {
    expect(await responderContestacaoNcAction(ID, PEDIDO, true, " Procede. ")).toEqual({ ok: true, id: ID });
    expect(h.responderContestacaoNc).toHaveBeenCalledWith({ contestacaoId: PEDIDO, aceitar: true, resposta: "Procede.", quemId: "u1" });
    expect(h.revalidatePath).toHaveBeenCalledWith("/nc");
    expect(h.revalidatePath).toHaveBeenCalledWith("/minhas-tarefas");
  });
  it("sem direito de gerir, sem texto, pedido já respondido ou de quem pergunta: recusa", async () => {
    h.podeGerirNc.mockResolvedValue(false);
    expect(await responderContestacaoNcAction(ID, PEDIDO, true, "x")).toMatchObject({ ok: false, error: expect.stringMatching(/gestor/i) });
    h.podeGerirNc.mockResolvedValue(true);
    expect(await responderContestacaoNcAction(ID, PEDIDO, false, " ")).toMatchObject({ ok: false, fieldErrors: { resposta: expect.any(String) } });
    h.listContestacoesNc.mockResolvedValue(new Map([[ID, [{ id: PEDIDO, decisao: "aceita", feito_por: "l1" }]]]));
    expect(await responderContestacaoNcAction(ID, PEDIDO, true, "x")).toMatchObject({ ok: false, error: expect.stringMatching(/recarregue/i) });
    h.listContestacoesNc.mockResolvedValue(new Map([[ID, [{ id: PEDIDO, decisao: "pendente", feito_por: "u1" }]]]));
    expect(await responderContestacaoNcAction(ID, PEDIDO, true, "x")).toMatchObject({ ok: false, error: expect.stringMatching(/outra pessoa/i) });
    expect(h.responderContestacaoNc).not.toHaveBeenCalled();
  });
});

describe("linhaDoTempoNcAction", () => {
  it("só para quem vê os relatórios da obra", async () => {
    expect(await linhaDoTempoNcAction(ID)).toEqual({ ok: true, itens: [] });
    h.podeVerRelatorios.mockResolvedValue(false);
    expect(await linhaDoTempoNcAction(ID)).toEqual({ ok: false });
    expect(await linhaDoTempoNcAction("x")).toEqual({ ok: false });
  });
});
