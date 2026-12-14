import { describe, it, expect, vi, beforeEach } from "vitest";
import { abrirNcAction, moverNcAction, ocorrenciasNcAction, salvarNcAction } from "../actions";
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
  revalidatePath.mockReset();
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

  it("cancelar exige motivo", async () => {
    const r = await moverNcAction(ID, "analise_causa", "cancelada");
    expect(r).toMatchObject({ ok: false, fieldErrors: { motivo_cancelamento: expect.any(String) } });
    const ok = await moverNcAction(ID, "analise_causa", "cancelada", { motivo_cancelamento: "Duplicada" });
    expect(ok).toEqual({ ok: true, id: ID });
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
