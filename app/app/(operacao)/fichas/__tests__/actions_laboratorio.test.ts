/**
 * 0227: ações do laboratório nas fichas — abrir ficha escolhendo a obra pelo nome, ligar e soltar equipamento,
 * descartar o próprio rascunho. A regra de acesso em si é provada em banco (C1342 a C1349); aqui, o contrato
 * das ações: usam as funções compartilhadas de `lib/auth.ts` e só enxergam o que as visões mínimas mostram.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";

const h = vi.hoisted(() => ({
  podePreencherFicha: vi.fn(),
  podeLigarEquipamentoLote: vi.fn(),
  podeTransitarFicha: vi.fn(),
  updateFichaStatus: vi.fn(),
  requireObraDaFicha: vi.fn(),
  requireUser: vi.fn(),
  listObras: vi.fn(),
  listEquipamentos: vi.fn(),
  createFicha: vi.fn(),
  ligar: vi.fn(),
  soltar: vi.fn(),
  revalidate: vi.fn(),
}));

vi.mock("@/lib/auth", () => ({
  podePreencherFicha: h.podePreencherFicha,
  podeLigarEquipamentoLote: h.podeLigarEquipamentoLote,
  podeTransitarFicha: h.podeTransitarFicha,
  requireObraDaFicha: h.requireObraDaFicha,
  requireUser: h.requireUser,
  podeEscrever: vi.fn().mockResolvedValue(false),
  listAccessibleObras: vi.fn().mockResolvedValue([]),
  SO_CONSULTA: "so consulta",
}));
vi.mock("@/lib/ficha/laboratorio", () => ({
  listObrasLaboratorio: h.listObras,
  listEquipamentosLaboratorio: h.listEquipamentos,
  ligarEquipamentoFicha: h.ligar,
  soltarEquipamentoFicha: h.soltar,
}));
vi.mock("@/lib/ficha/queries", () => ({ createFicha: h.createFicha, updateFichaStatus: h.updateFichaStatus }));
vi.mock("@/lib/equipamento/queries", () => ({
  getEquipamentoById: vi.fn(),
  getEquipamentoByIdentifier: vi.fn(),
  linkEquipamentosToFicha: vi.fn(),
}));
vi.mock("@/lib/supabase-server", () => ({
  createServerClient: async () => ({
    from: () => ({
      select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { criado_por: "lab-1" }, error: null }) }) }),
    }),
  }),
}));
vi.mock("next/cache", () => ({ revalidatePath: h.revalidate }));

import { abrirFichaLaboratorioAction } from "../nova/actions";
import { ligarEquipamentoFichaAction, soltarEquipamentoFichaAction, updateFichaStatusAction } from "../actions";

const OBRA = "11111111-1111-4111-8111-111111111111";
const FICHA = "22222222-2222-4222-8222-222222222222";
const EQ = "33333333-3333-4333-8333-333333333333";

beforeEach(() => {
  vi.clearAllMocks();
  h.requireUser.mockResolvedValue({ id: "lab-1" });
  h.podePreencherFicha.mockResolvedValue(true);
  h.podeLigarEquipamentoLote.mockResolvedValue(true);
  h.podeTransitarFicha.mockResolvedValue(true);
  h.updateFichaStatus.mockResolvedValue({ id: FICHA });
  h.requireObraDaFicha.mockResolvedValue(OBRA);
  h.listObras.mockResolvedValue([{ id: OBRA, nome: "Obra A1" }]);
  h.listEquipamentos.mockResolvedValue([
    { id: EQ, codigo: "EQ-1", descricao: "Prensa", ativo: true },
    { id: "44444444-4444-4444-8444-444444444444", codigo: "EQ-2", descricao: "Estufa", ativo: false },
  ]);
  h.createFicha.mockResolvedValue({ id: FICHA, unique_id: "U-1" });
  h.ligar.mockResolvedValue({});
  h.soltar.mockResolvedValue({});
});

describe("abrirFichaLaboratorioAction", () => {
  it("abre o rascunho na obra escolhida pelo nome, com o nome da visão e sem trecho nem etapa", async () => {
    const r = await abrirFichaLaboratorioAction({ obraId: OBRA, feCode: "FE17" });
    expect(r).toEqual({ ok: true, fichaId: FICHA, uniqueId: "U-1" });
    const [obraArg, payload] = h.createFicha.mock.calls[0];
    expect(obraArg).toBe(OBRA);
    expect(payload.obra).toBe("Obra A1");
    expect(payload.etapa_obra_id ?? null).toBeNull();
  });

  it("liga o equipamento ativo escolhido", async () => {
    await abrirFichaLaboratorioAction({ obraId: OBRA, feCode: "FE17", equipamentoId: EQ });
    expect(h.ligar).toHaveBeenCalledWith(FICHA, EQ);
  });

  it("recusa equipamento inativo ou fora da lista, sem criar a ficha", async () => {
    const inativo = await abrirFichaLaboratorioAction({ obraId: OBRA, feCode: "FE17", equipamentoId: "44444444-4444-4444-8444-444444444444" });
    expect(inativo.ok).toBe(false);
    const fora = await abrirFichaLaboratorioAction({ obraId: OBRA, feCode: "FE17", equipamentoId: "55555555-5555-4555-8555-555555555555" });
    expect(fora.ok).toBe(false);
    expect(h.createFicha).not.toHaveBeenCalled();
  });

  it("recusa obra fora da lista do laboratório (outra concessão)", async () => {
    h.listObras.mockResolvedValue([]);
    const r = await abrirFichaLaboratorioAction({ obraId: OBRA, feCode: "FE17" });
    expect(r.ok).toBe(false);
    expect(h.createFicha).not.toHaveBeenCalled();
  });

  it("quem não preenche ficha na obra não abre", async () => {
    h.podePreencherFicha.mockResolvedValue(false);
    const r = await abrirFichaLaboratorioAction({ obraId: OBRA, feCode: "FE17" });
    expect(r).toEqual({ ok: false, error: "so consulta" });
    expect(h.createFicha).not.toHaveBeenCalled();
  });
});

describe("ligar e soltar equipamento da ficha", () => {
  it("liga: obra vem da ficha, equipamento tem de ser ativo e estar na lista", async () => {
    expect(await ligarEquipamentoFichaAction(FICHA, EQ)).toEqual({ ok: true });
    expect(h.requireObraDaFicha).toHaveBeenCalledWith(FICHA);
    expect(h.ligar).toHaveBeenCalledWith(FICHA, EQ);
    expect((await ligarEquipamentoFichaAction(FICHA, "44444444-4444-4444-8444-444444444444")).ok).toBe(false);
    expect(h.ligar).toHaveBeenCalledTimes(1);
  });

  it("solta o equipamento", async () => {
    expect(await soltarEquipamentoFichaAction(FICHA, EQ)).toEqual({ ok: true });
    expect(h.soltar).toHaveBeenCalledWith(FICHA, EQ);
  });

  it("DECISÃO-373: ficha de colega (função compartilhada nega): nenhuma das duas grava, com frase própria", async () => {
    h.podeLigarEquipamentoLote.mockResolvedValue(false);
    const msg = "O laboratório liga equipamento e lote só na ficha que ele abriu.";
    expect(await ligarEquipamentoFichaAction(FICHA, EQ)).toEqual({ ok: false, error: msg });
    expect(await soltarEquipamentoFichaAction(FICHA, EQ)).toEqual({ ok: false, error: msg });
    expect(h.podeLigarEquipamentoLote).toHaveBeenCalledWith(OBRA, { criado_por: "lab-1" }, "lab-1");
    expect(h.ligar).not.toHaveBeenCalled();
    expect(h.soltar).not.toHaveBeenCalled();
  });

  it("sem permissão de preencher, nenhuma das duas grava", async () => {
    h.podePreencherFicha.mockResolvedValue(false);
    h.podeLigarEquipamentoLote.mockResolvedValue(false);
    expect((await ligarEquipamentoFichaAction(FICHA, EQ)).ok).toBe(false);
    expect((await soltarEquipamentoFichaAction(FICHA, EQ)).ok).toBe(false);
    expect(h.ligar).not.toHaveBeenCalled();
    expect(h.soltar).not.toHaveBeenCalled();
  });

  it("erro do banco volta como frase, sem lançar", async () => {
    h.ligar.mockResolvedValue({ error: "Não foi possível ligar o equipamento." });
    expect(await ligarEquipamentoFichaAction(FICHA, EQ)).toEqual({ ok: false, error: "Não foi possível ligar o equipamento." });
  });
});

// M2: o laboratório (não escreve na obra) move a ficha entre os três estados de preenchimento; a decisão é de `podeTransitarFicha`.
describe("updateFichaStatusAction — laboratório", () => {
  const form = (novoStatus: string, extra: Record<string, string> = {}) => {
    const fd = new FormData();
    fd.set("fichaId", FICHA);
    fd.set("novoStatus", novoStatus);
    for (const [k, v] of Object.entries(extra)) fd.set(k, v);
    return fd;
  };

  it("aceita o que a função compartilhada aceita e entrega à fila de status sem parecer", async () => {
    const r = await updateFichaStatusAction(null, form("em_coleta", { parecer: "aprovado" }));
    expect(r).toEqual({ ok: true, fichaId: FICHA });
    expect(h.podeTransitarFicha).toHaveBeenCalledWith(OBRA, expect.anything(), "em_coleta", "lab-1");
    const opts = h.updateFichaStatus.mock.calls[0][3];
    expect(opts.parecer).toBeUndefined();
  });

  it("descarte do próprio rascunho também segue sem o parecer do formulário", async () => {
    const r = await updateFichaStatusAction(null, form("descartado", { justificativa: "rascunho aberto por engano pelo laboratório", parecer: "aprovado" }));
    expect(r?.ok).toBe(true);
    expect(h.updateFichaStatus.mock.calls[0][3].parecer).toBeUndefined();
  });

  it("recusa o que a função compartilhada nega (validar, reprovar, repetir, reabrir, descartar alheio)", async () => {
    h.podeTransitarFicha.mockResolvedValue(false);
    for (const destino of ["validado", "reprovado", "repetido", "descartado"]) {
      const r = await updateFichaStatusAction(null, form(destino, { justificativa: "justificativa com mais de vinte caracteres" }));
      expect(r?.ok).toBe(false);
    }
    expect(h.updateFichaStatus).not.toHaveBeenCalled();
  });
});
