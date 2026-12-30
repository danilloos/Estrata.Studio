import { describe, it, expect, vi, beforeEach } from "vitest";
import {
  abrirNcAction,
  decidirCancelamentoNcAction,
  moverNcAction,
  ocorrenciasNcAction,
  pedirCancelamentoNcAction,
  repetirEnsaioNcAction,
  retirarCancelamentoNcAction,
  salvarNcAction,
  transferirResponsavelNcAction,
} from "../actions";
import type { NcCard } from "@/lib/tarefa/nc/queries";

const podeEscrever = vi.fn();
const podeMoverNc = vi.fn();
const podeGerirNc = vi.fn();
const podeVerRelatorios = vi.fn();
const getNc = vi.fn();
const salvarCamposNc = vi.fn();
const moverEtapaNc = vi.fn();
const abrirNcManual = vi.fn();
const listOcorrenciasNc = vi.fn();
const pedirCancelamentoNc = vi.fn();
const decidirCancelamentoNc = vi.fn();
const retirarCancelamentoNc = vi.fn();
const listPedidosCancelamentoNc = vi.fn();
const transferirResponsavelNc = vi.fn();
const listRepeticoesNc = vi.fn();
const origemFichaDaNc = vi.fn();
const getFichaById = vi.fn();
const createFicha = vi.fn();
const revalidatePath = vi.fn();

vi.mock("@/lib/auth", () => ({
  SO_CONSULTA: "so consulta",
  requireUser: vi.fn().mockResolvedValue({ id: "user-1" }),
  requireActiveObra: vi.fn().mockResolvedValue("44444444-4444-4444-8444-444444444444"),
  podeEscrever: (o: unknown) => podeEscrever(o),
  podeMoverNc: (id: unknown) => podeMoverNc(id),
  podeGerirNc: (o: unknown) => podeGerirNc(o),
  podeVerRelatorios: (o: unknown) => podeVerRelatorios(o),
}));
vi.mock("@/lib/tarefa/nc/queries", () => ({
  getNc: (id: unknown) => getNc(id),
  salvarCamposNc: (id: unknown, p: unknown) => salvarCamposNc(id, p),
  moverEtapaNc: (a: unknown) => moverEtapaNc(a),
  abrirNcManual: (a: unknown) => abrirNcManual(a),
  listOcorrenciasNc: (id: unknown) => listOcorrenciasNc(id),
  pedirCancelamentoNc: (a: unknown) => pedirCancelamentoNc(a),
  decidirCancelamentoNc: (a: unknown) => decidirCancelamentoNc(a),
  retirarCancelamentoNc: (id: unknown) => retirarCancelamentoNc(id),
  listPedidosCancelamentoNc: (ids: unknown) => listPedidosCancelamentoNc(ids),
  transferirResponsavelNc: (a: unknown) => transferirResponsavelNc(a),
  listRepeticoesNc: (ids: unknown) => listRepeticoesNc(ids),
  origemFichaDaNc: (id: unknown) => origemFichaDaNc(id),
}));
vi.mock("@/lib/ficha/queries", () => ({
  getFichaById: (id: unknown, o: unknown) => getFichaById(id, o),
  createFicha: (o: unknown, p: unknown) => createFicha(o, p),
}));
vi.mock("next/cache", () => ({ revalidatePath: (p: string) => revalidatePath(p) }));

const ID = "11111111-1111-4111-8111-111111111111";
const OBRA = "44444444-4444-4444-8444-444444444444";

function nc(over: Partial<NcCard> = {}): NcCard {
  return {
    id: ID, obra_id: OBRA, obra_nome: "Obra", numero: "NC-2026-0001", titulo: "NC", descricao: null,
    prioridade: "alta", etapa_nc: "analise_causa", prazo: null, posicao: 1, criado_em: "2026-11-01",
    criado_por: null, origem_href: null, origem_nc: "outra", referencia: null, disposicao: "retrabalhar",
    disposicao_justificativa: null, causa_raiz: null, acao_corretiva: null, evidencia_eficacia: null,
    motivo_cancelamento: null, migrada: false, responsaveis: [], ...over,
  };
}

beforeEach(() => {
  for (const f of [podeEscrever, podeMoverNc, podeGerirNc, podeVerRelatorios]) f.mockReset().mockResolvedValue(true);
  getNc.mockReset().mockResolvedValue(nc());
  salvarCamposNc.mockReset().mockResolvedValue({ ok: true, id: ID });
  moverEtapaNc.mockReset().mockResolvedValue({ ok: true, id: ID });
  abrirNcManual.mockReset().mockResolvedValue({ ok: true, id: ID });
  pedirCancelamentoNc.mockReset().mockResolvedValue({ ok: true, id: PEDIDO });
  decidirCancelamentoNc.mockReset().mockResolvedValue({ ok: true, resultado: "aceito" });
  retirarCancelamentoNc.mockReset().mockResolvedValue({ ok: true });
  listPedidosCancelamentoNc.mockReset().mockResolvedValue(new Map([[ID, { pendente: pedidoPendente(), ultimaRecusa: null }]]));
  transferirResponsavelNc.mockReset().mockResolvedValue({ ok: true });
  listRepeticoesNc.mockReset().mockResolvedValue(new Map());
  origemFichaDaNc.mockReset().mockResolvedValue(FICHA);
  getFichaById.mockReset().mockResolvedValue({ id: FICHA, fe_code: "FE07", familia: "concreto", variante: null, atributos: {}, contrato: "C" });
  createFicha.mockReset().mockResolvedValue({ id: NOVA });
  revalidatePath.mockReset();
});

const FICHA = "77777777-7777-4777-8777-777777777777";
const NOVA = "88888888-8888-4888-8888-888888888888";

describe("repetirEnsaioNcAction (0241)", () => {
  it("abre uma ficha nova do mesmo ensaio, ligada à NC", async () => {
    expect(await repetirEnsaioNcAction(ID)).toEqual({ ok: true, id: NOVA });
    expect(getFichaById).toHaveBeenCalledWith(FICHA, OBRA);
    expect(createFicha).toHaveBeenCalledWith(OBRA, expect.objectContaining({ fe_code: "FE07", repete_nc_id: ID, resultado_bruto: {} }));
    expect(revalidatePath).toHaveBeenCalledWith("/nc");
    expect(revalidatePath).toHaveBeenCalledWith("/fichas");
  });
  it("quem só consulta e quem não move a NC não abrem", async () => {
    podeEscrever.mockResolvedValue(false);
    expect(await repetirEnsaioNcAction(ID)).toMatchObject({ ok: false, error: "so consulta" });
    podeEscrever.mockResolvedValue(true);
    podeMoverNc.mockResolvedValue(false);
    expect(await repetirEnsaioNcAction(ID)).toMatchObject({ ok: false, error: expect.stringContaining("responsável") });
    expect(createFicha).not.toHaveBeenCalled();
  });
  it("NC encerrada, NC que não veio de ficha e ficha apagada são recusadas com frase própria", async () => {
    getNc.mockResolvedValue(nc({ etapa_nc: "encerrada" }));
    expect(await repetirEnsaioNcAction(ID)).toMatchObject({ ok: false, error: expect.stringMatching(/encerrada ou cancelada/i) });
    getNc.mockResolvedValue(nc());
    origemFichaDaNc.mockResolvedValue(null);
    expect(await repetirEnsaioNcAction(ID)).toMatchObject({ ok: false, error: expect.stringMatching(/ficha de ensaio/i) });
    origemFichaDaNc.mockResolvedValue(FICHA);
    getFichaById.mockResolvedValue(null);
    expect(await repetirEnsaioNcAction(ID)).toMatchObject({ ok: false, error: expect.stringMatching(/não foi encontrada/i) });
    expect(createFicha).not.toHaveBeenCalled();
  });
  it("com repetição viva não abre outra; descartada permite", async () => {
    listRepeticoesNc.mockResolvedValue(new Map([[ID, [{ id: NOVA, codigo: "PCS-000002", status: "em_ensaio" }]]]));
    expect(await repetirEnsaioNcAction(ID)).toMatchObject({ ok: false, error: expect.stringContaining("PCS-000002") });
    expect(createFicha).not.toHaveBeenCalled();
    listRepeticoesNc.mockResolvedValue(new Map([[ID, [{ id: NOVA, codigo: "PCS-000002", status: "descartado" }]]]));
    expect(await repetirEnsaioNcAction(ID)).toMatchObject({ ok: true });
  });
  it("erro do banco volta como erro", async () => {
    createFicha.mockResolvedValue({ error: "falhou" });
    expect(await repetirEnsaioNcAction(ID)).toEqual({ ok: false, error: "falhou" });
  });
  it("encerrar espera o resultado do ensaio repetido", async () => {
    getNc.mockResolvedValue(nc({ etapa_nc: "verificacao_eficacia", causa_raiz: "c", acao_corretiva: "a", evidencia_eficacia: "e" }));
    listRepeticoesNc.mockResolvedValue(new Map([[ID, [{ id: NOVA, codigo: "PCS-000002", status: "em_ensaio" }]]]));
    expect(await moverNcAction(ID, "verificacao_eficacia", "encerrada")).toMatchObject({ ok: false, error: expect.stringContaining("PCS-000002") });
    expect(moverEtapaNc).not.toHaveBeenCalled();
    listRepeticoesNc.mockResolvedValue(new Map([[ID, [{ id: NOVA, codigo: "PCS-000002", status: "validado" }]]]));
    expect(await moverNcAction(ID, "verificacao_eficacia", "encerrada")).toMatchObject({ ok: true });
  });
});

const PEDIDO = "55555555-5555-4555-8555-555555555555";
const OUTRO = "66666666-6666-4666-8666-666666666666";
function pedidoPendente(over: Record<string, unknown> = {}) {
  return {
    id: PEDIDO, tarefa_id: ID, categoria: "erro_digitacao", motivo: "m", evidencia: "e", nc_duplicada_id: null,
    nc_duplicada_numero: null, solicitado_por: "outra-pessoa", solicitado_por_nome: "Outra", solicitado_em: "2026-12-26T10:00:00Z",
    decisao: "pendente", decidido_por_nome: null, decidido_em: null, nota_decisao: null, ...over,
  };
}

const PEDIDO_OK = { categoria: "erro_digitacao", motivo: "Digitei errado.", evidencia: "Planilha 4.", duplicadaId: "" };

describe("pedirCancelamentoNcAction (0230)", () => {
  it("gestor ou admin pede; o pedido vai com quem pediu", async () => {
    const r = await pedirCancelamentoNcAction(ID, PEDIDO_OK);
    expect(r).toEqual({ ok: true, id: ID });
    expect(pedirCancelamentoNc).toHaveBeenCalledWith({ tarefaId: ID, ...PEDIDO_OK, solicitanteId: "user-1" });
    expect(revalidatePath).toHaveBeenCalledWith("/nc");
  });
  it("texto acima de 2000 caracteres: frase do campo, nada vai ao banco", async () => {
    const r = await pedirCancelamentoNcAction(ID, { ...PEDIDO_OK, motivo: "a".repeat(2001) });
    expect(r).toMatchObject({ ok: false, fieldErrors: { motivo: expect.stringMatching(/2000/) } });
    expect(await pedirCancelamentoNcAction(ID, { ...PEDIDO_OK, evidencia: "a".repeat(2001) })).toMatchObject({
      ok: false,
      fieldErrors: { evidencia: expect.stringMatching(/2000/) },
    });
    expect(pedirCancelamentoNc).not.toHaveBeenCalled();
  });
  it("sem categoria, motivo ou evidência: frase do campo, nada vai ao banco", async () => {
    expect(await pedirCancelamentoNcAction(ID, { ...PEDIDO_OK, motivo: " " })).toMatchObject({ ok: false, fieldErrors: { motivo: expect.any(String) } });
    expect(await pedirCancelamentoNcAction(ID, { ...PEDIDO_OK, categoria: "x" })).toMatchObject({ ok: false, fieldErrors: { categoria: expect.any(String) } });
    expect(pedirCancelamentoNc).not.toHaveBeenCalled();
  });
  it("quem não gerencia NC não pede", async () => {
    podeGerirNc.mockResolvedValue(false);
    expect(await pedirCancelamentoNcAction(ID, PEDIDO_OK)).toMatchObject({ ok: false, error: expect.stringContaining("gestor") });
    expect(pedirCancelamentoNc).not.toHaveBeenCalled();
  });
  it("NC encerrada ou cancelada nunca muda", async () => {
    getNc.mockResolvedValue(nc({ etapa_nc: "encerrada" }));
    expect(await pedirCancelamentoNcAction(ID, PEDIDO_OK)).toMatchObject({ ok: false, error: expect.stringMatching(/encerrada ou cancelada/i) });
    expect(pedirCancelamentoNc).not.toHaveBeenCalled();
  });
  it("erro do banco volta como frase", async () => {
    pedirCancelamentoNc.mockResolvedValue({ ok: false, error: "Já existe um pedido." });
    expect(await pedirCancelamentoNcAction(ID, PEDIDO_OK)).toEqual({ ok: false, error: "Já existe um pedido." });
  });
});

describe("decidirCancelamentoNcAction (0230)", () => {
  it("outra pessoa confirma", async () => {
    const r = await decidirCancelamentoNcAction(ID, PEDIDO, true);
    expect(r).toEqual({ ok: true, id: ID });
    expect(decidirCancelamentoNc).toHaveBeenCalledWith({ pedidoId: PEDIDO, aceitar: true, nota: undefined, decisorId: "user-1" });
    expect(revalidatePath).toHaveBeenCalledWith("/nc");
  });
  it("quem pediu não confere o próprio pedido, com frase simples, sem ir ao banco", async () => {
    listPedidosCancelamentoNc.mockResolvedValue(new Map([[ID, { pendente: pedidoPendente({ solicitado_por: "user-1" }), ultimaRecusa: null }]]));
    const r = await decidirCancelamentoNcAction(ID, PEDIDO, true);
    expect(r).toMatchObject({ ok: false, error: expect.stringMatching(/outra pessoa precisa conferir/i) });
    expect(decidirCancelamentoNc).not.toHaveBeenCalled();
  });
  it("recusar exige dizer por quê", async () => {
    expect(await decidirCancelamentoNcAction(ID, PEDIDO, false, "  ")).toMatchObject({ ok: false, fieldErrors: { nota: expect.any(String) } });
    expect(decidirCancelamentoNc).not.toHaveBeenCalled();
    expect(await decidirCancelamentoNcAction(ID, PEDIDO, false, "A prova não confere.")).toEqual({ ok: true, id: ID });
    expect(decidirCancelamentoNc.mock.calls[0][0]).toMatchObject({ aceitar: false, nota: "A prova não confere." });
  });
  it("nota acima de 2000 caracteres: frase do campo, nada vai ao banco", async () => {
    expect(await decidirCancelamentoNcAction(ID, PEDIDO, true, "a".repeat(2001))).toMatchObject({
      ok: false,
      fieldErrors: { nota: expect.stringMatching(/2000/) },
    });
    expect(decidirCancelamentoNc).not.toHaveBeenCalled();
  });
  it("pedido que não é o pendente desta NC é recusado", async () => {
    expect(await decidirCancelamentoNcAction(ID, OUTRO, true)).toMatchObject({ ok: false });
    expect(decidirCancelamentoNc).not.toHaveBeenCalled();
  });
  it("quem não gerencia NC não decide", async () => {
    podeGerirNc.mockResolvedValue(false);
    expect(await decidirCancelamentoNcAction(ID, PEDIDO, true)).toMatchObject({ ok: false });
    expect(decidirCancelamentoNc).not.toHaveBeenCalled();
  });
});

describe("retirarCancelamentoNcAction (0230)", () => {
  it("só quem pediu retira", async () => {
    expect(await retirarCancelamentoNcAction(ID, PEDIDO)).toMatchObject({ ok: false, error: expect.stringMatching(/só quem pediu/i) });
    expect(retirarCancelamentoNc).not.toHaveBeenCalled();
    listPedidosCancelamentoNc.mockResolvedValue(new Map([[ID, { pendente: pedidoPendente({ solicitado_por: "user-1" }), ultimaRecusa: null }]]));
    expect(await retirarCancelamentoNcAction(ID, PEDIDO)).toEqual({ ok: true, id: ID });
    expect(retirarCancelamentoNc).toHaveBeenCalledWith(PEDIDO);
  });
});

describe("transferirResponsavelNcAction (0230)", () => {
  it("gestor ou admin passa a NC a outra pessoa", async () => {
    expect(await transferirResponsavelNcAction(ID, OUTRO)).toEqual({ ok: true, id: ID });
    expect(transferirResponsavelNc).toHaveBeenCalledWith({ tarefaId: ID, novoUserId: OUTRO, porUserId: "user-1" });
    expect(revalidatePath).toHaveBeenCalledWith("/nc");
  });
  it("quem não gerencia NC não transfere; id inválido é recusado", async () => {
    expect(await transferirResponsavelNcAction(ID, "x")).toMatchObject({ ok: false });
    podeGerirNc.mockResolvedValue(false);
    expect(await transferirResponsavelNcAction(ID, OUTRO)).toMatchObject({ ok: false });
    expect(transferirResponsavelNc).not.toHaveBeenCalled();
  });
});

describe("ocorrenciasNcAction (DECISÃO-82)", () => {
  it("só lê as ocorrências de NC que a RLS mostra (getNc antes)", async () => {
    const itens = [{ id: "c1", codigo: "GPSA-AA5K", href: "/saidas?ticket=s2" }];
    listOcorrenciasNc.mockResolvedValue({ ok: true, itens });
    expect(await ocorrenciasNcAction(ID)).toEqual({ ok: true, itens });
    expect(getNc).toHaveBeenCalledWith(ID);
    getNc.mockResolvedValue(null);
    listOcorrenciasNc.mockClear();
    expect(await ocorrenciasNcAction(ID)).toEqual({ ok: true, itens: [] });
    expect(listOcorrenciasNc).not.toHaveBeenCalled();
    expect(await ocorrenciasNcAction("x")).toEqual({ ok: true, itens: [] });
  });

  it("4b-c: erro na leitura chega como erro (não lista vazia)", async () => {
    listOcorrenciasNc.mockResolvedValue({ ok: false });
    expect(await ocorrenciasNcAction(ID)).toEqual({ ok: false });
  });

  it("P-04: quem não vê relatórios na obra da NC (fiscal, apontador) recebe lista vazia, sem ler ocorrências", async () => {
    podeVerRelatorios.mockResolvedValue(false);
    listOcorrenciasNc.mockClear();
    expect(await ocorrenciasNcAction(ID)).toEqual({ ok: true, itens: [] });
    expect(podeVerRelatorios).toHaveBeenCalledWith(OBRA);
    expect(listOcorrenciasNc).not.toHaveBeenCalled();
  });
});

describe("moverNcAction", () => {
  it("recusa sem causa raiz e devolve o campo", async () => {
    const r = await moverNcAction(ID, "analise_causa", "acao_corretiva");
    expect(r).toMatchObject({ ok: false, fieldErrors: { causa_raiz: expect.any(String) } });
    expect(moverEtapaNc).not.toHaveBeenCalled();
  });

  it("grava os campos e depois muda a etapa", async () => {
    const r = await moverNcAction(ID, "analise_causa", "acao_corretiva", { causa_raiz: "  Falta de compactação  " });
    expect(r).toEqual({ ok: true, id: ID });
    expect(salvarCamposNc).toHaveBeenCalledWith(ID, { causa_raiz: "Falta de compactação" });
    expect(moverEtapaNc).toHaveBeenCalledWith({ tarefaId: ID, de: "analise_causa", para: "acao_corretiva" });
    expect(revalidatePath).toHaveBeenCalledWith("/nc");
  });

  it("leitor não move", async () => {
    podeEscrever.mockResolvedValue(false);
    expect(await moverNcAction(ID, "analise_causa", "disposicao")).toEqual({ ok: false, error: "so consulta" });
  });

  it("quem não é responsável nem gestor não move", async () => {
    podeMoverNc.mockResolvedValue(false);
    const r = await moverNcAction(ID, "analise_causa", "disposicao");
    expect(r).toMatchObject({ ok: false });
    expect(moverEtapaNc).not.toHaveBeenCalled();
  });

  it("encerrar exige gestor/admin da obra", async () => {
    getNc.mockResolvedValue(nc({ etapa_nc: "verificacao_eficacia", evidencia_eficacia: "Ensaio ok" }));
    podeGerirNc.mockResolvedValue(false);
    const r = await moverNcAction(ID, "verificacao_eficacia", "encerrada");
    expect(r).toMatchObject({ ok: false, error: expect.stringContaining("gestor") });
    expect(moverEtapaNc).not.toHaveBeenCalled();
  });

  it("0230: cancelar não é movimento, nem com motivo: a pessoa faz o pedido e outra confere", async () => {
    const r = await moverNcAction(ID, "analise_causa", "cancelada");
    expect(r).toMatchObject({ ok: false, error: expect.stringMatching(/pedido de cancelamento/i) });
    const comMotivo = await moverNcAction(ID, "analise_causa", "cancelada", { motivo_cancelamento: "Duplicada" });
    expect(comMotivo).toMatchObject({ ok: false, error: expect.stringMatching(/pedido de cancelamento/i) });
    expect(salvarCamposNc).not.toHaveBeenCalled();
    expect(moverEtapaNc).not.toHaveBeenCalled();
  });

  it("0230: voltar etapa exige o motivo escrito, que é gravado antes do movimento", async () => {
    const sem = await moverNcAction(ID, "analise_causa", "disposicao");
    expect(sem).toMatchObject({ ok: false, fieldErrors: { motivo_retorno: expect.any(String) } });
    expect(moverEtapaNc).not.toHaveBeenCalled();
    const ok = await moverNcAction(ID, "analise_causa", "disposicao", { motivo_retorno: "  Disposição errada.  " });
    expect(ok).toEqual({ ok: true, id: ID });
    expect(salvarCamposNc).toHaveBeenCalledWith(ID, { motivo_retorno: "Disposição errada." });
    expect(moverEtapaNc).toHaveBeenCalledWith({ tarefaId: ID, de: "analise_causa", para: "disposicao" });
  });

  it("recusa quando a etapa mudou no servidor", async () => {
    getNc.mockResolvedValue(nc({ etapa_nc: "acao_corretiva" }));
    const r = await moverNcAction(ID, "analise_causa", "acao_corretiva", { causa_raiz: "x" });
    expect(r).toMatchObject({ ok: false, error: expect.stringContaining("mudou") });
  });

  it("recusa id e etapa inválidos", async () => {
    expect(await moverNcAction("x", "analise_causa", "disposicao")).toMatchObject({ ok: false });
    expect(await moverNcAction(ID, "analise_causa", "qualquer")).toMatchObject({ ok: false });
  });
});

describe("salvarNcAction", () => {
  it("salva campos sem mexer na etapa", async () => {
    const r = await salvarNcAction(ID, { causa_raiz: "Chuva" });
    expect(r).toEqual({ ok: true, id: ID });
    expect(salvarCamposNc).toHaveBeenCalledWith(ID, { causa_raiz: "Chuva" });
    expect(moverEtapaNc).not.toHaveBeenCalled();
  });
  it("leitor não salva", async () => {
    podeEscrever.mockResolvedValue(false);
    expect(await salvarNcAction(ID, { causa_raiz: "x" })).toEqual({ ok: false, error: "so consulta" });
  });
});

describe("abrirNcAction", () => {
  function form(over: Record<string, string> = {}): FormData {
    const fd = new FormData();
    const base = { titulo: "Trinca no revestimento", descricao: "", prioridade: "alta", prazo: "", origem_nc: "fiscalizacao", referencia: "Ofício 12", ...over };
    for (const [k, v] of Object.entries(base)) fd.set(k, v);
    return fd;
  }
  it("abre NC manual", async () => {
    const r = await abrirNcAction(null, form());
    expect(r).toEqual({ ok: true, id: ID });
    expect(abrirNcManual).toHaveBeenCalledWith(expect.objectContaining({ obraId: OBRA, origem_nc: "fiscalizacao", referencia: "Ofício 12" }));
  });
  it("não aceita ficha_reprovada como origem manual", async () => {
    const r = await abrirNcAction(null, form({ origem_nc: "ficha_reprovada" }));
    expect(r).toMatchObject({ ok: false, fieldErrors: { origem_nc: expect.any(String) } });
  });
  it("título curto é recusado", async () => {
    expect(await abrirNcAction(null, form({ titulo: "ab" }))).toMatchObject({ ok: false });
  });
  it("P-06: descrição acima de 2.000 devolve a frase do campo", async () => {
    const r = await abrirNcAction(null, form({ descricao: "x".repeat(2001) }));
    expect(r).toMatchObject({
      ok: false,
      fieldErrors: { descricao: "Descrição deve ter no máximo 2000 caracteres." },
    });
  });
  it("leitor não abre", async () => {
    podeEscrever.mockResolvedValue(false);
    expect(await abrirNcAction(null, form())).toEqual({ ok: false, error: "so consulta" });
  });
});
