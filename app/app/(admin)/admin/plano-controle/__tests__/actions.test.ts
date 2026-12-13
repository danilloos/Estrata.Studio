import { describe, it, expect, vi, beforeEach } from "vitest";

const salvarMock = vi.fn();
const baseMock = vi.fn();
const restaurarMock = vi.fn();
const historicoMock = vi.fn();
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => ({ id: "u1" }) }));
vi.mock("@/lib/limite_aceite/queries", () => ({
  salvarLimiteAceite: (a: unknown) => salvarMock(a),
  removerLimiteAceite: vi.fn(),
  getValoresBaseLimite: (...a: unknown[]) => baseMock(...a),
  restaurarCampoLimite: (a: unknown) => restaurarMock(a),
  listHistoricoLimite: (...a: unknown[]) => historicoMock(...a),
}));
const criarJobMock = vi.fn();
const processarMock = vi.fn();
const listarJobsMock = vi.fn();
const afterMock = vi.fn();
const filaMock = vi.fn();
vi.mock("next/server", () => ({ after: (fn: () => unknown) => afterMock(fn) }));
vi.mock("@/lib/ficha/recalculo_job", () => ({
  criarJobRecalculo: (a: unknown) => criarJobMock(a),
  processarFilaRecalculo: (...a: unknown[]) => processarMock(...a),
  listarJobsRecentes: (...a: unknown[]) => listarJobsMock(...a),
  filaPendenteDoUsuario: () => filaMock(),
}));
vi.mock("@/lib/fe_habilitada/queries", () => ({ salvarFeHabilitada: vi.fn(), removerFeHabilitada: vi.fn() }));
vi.mock("@/lib/gate/queries", () => ({ salvarGateRegra: vi.fn(), removerGateRegra: vi.fn() }));

import {
  salvarLimiteAceiteAction,
  salvarCampoLimiteAction,
  restaurarCampoLimiteAction,
  historicoLimiteAction,
  recalcularFichasAbertasAction,
  listarRecalculosAction,
} from "../actions";

const base = { obraId: null, tipo: "meta_gc", valores: { min_percent: 98 } };

describe("salvarLimiteAceiteAction — justificativa (T-227)", () => {
  beforeEach(() => {
    salvarMock.mockReset();
    salvarMock.mockResolvedValue({ ok: true, id: "l1" });
  });

  it("repassa a justificativa com trim", async () => {
    await salvarLimiteAceiteAction({ ...base, justificativa: "  Aditivo 7 " });
    expect(salvarMock.mock.calls[0][0].justificativa).toBe("Aditivo 7");
  });

  it.each([undefined, "", "   ", "x".repeat(2001)])("recusa justificativa %j", async (j) => {
    const r = await salvarLimiteAceiteAction({ ...base, justificativa: j as never });
    expect(r?.ok).toBe(false);
    if (r && !r.ok) expect(r.fieldErrors?.justificativa).toBeTruthy();
    expect(salvarMock).not.toHaveBeenCalled();
  });
});

describe("calibração por campo (T-227 S2.2)", () => {
  const OBRA = "11111111-1111-4111-8111-111111111111";
  beforeEach(() => {
    salvarMock.mockReset();
    baseMock.mockReset();
    restaurarMock.mockReset();
    historicoMock.mockReset();
    salvarMock.mockResolvedValue({ ok: true, id: "l1" });
    baseMock.mockResolvedValue({ pp_ate_20_rap: 0.3, pp_20_30_rap: 0.4, pp_acima_30_rap: 0.5 });
    restaurarMock.mockResolvedValue({ ok: true, id: "l1" });
    historicoMock.mockResolvedValue([]);
  });

  it("salvarCampoLimiteAction grava o tipo inteiro com só o campo trocado", async () => {
    const r = await salvarCampoLimiteAction({
      obraId: OBRA, tipo: "tolerancia_teor", campo: "pp_20_30_rap", valor: 0.6, justificativa: " motivo ",
    });
    expect(r?.ok).toBe(true);
    expect(baseMock).toHaveBeenCalledWith(OBRA, "tolerancia_teor");
    expect(salvarMock).toHaveBeenCalledWith({
      obraId: OBRA,
      tipo: "tolerancia_teor",
      valores: { pp_ate_20_rap: 0.3, pp_20_30_rap: 0.6, pp_acima_30_rap: 0.5 },
      justificativa: "motivo",
    });
  });

  it.each([
    ["tipo inválido", { tipo: "xx" }],
    ["campo que não é do tipo", { campo: "min_percent" }],
    ["valor não finito", { valor: Number.NaN }],
    ["justificativa vazia", { justificativa: "  " }],
    ["obraId que não é uuid", { obraId: "abc" }],
  ])("salvarCampoLimiteAction recusa %s sem gravar", async (_n, over) => {
    const r = await salvarCampoLimiteAction({
      obraId: null, tipo: "tolerancia_teor", campo: "pp_20_30_rap", valor: 0.6, justificativa: "ok", ...over,
    } as never);
    expect(r?.ok).toBe(false);
    expect(salvarMock).not.toHaveBeenCalled();
  });

  it("restaurarCampoLimiteAction repassa e valida", async () => {
    const r = await restaurarCampoLimiteAction({ obraId: null, tipo: "tolerancia_teor", campo: "pp_20_30_rap" });
    expect(r?.ok).toBe(true);
    expect(restaurarMock).toHaveBeenCalledWith({ obraId: null, tipo: "tolerancia_teor", campo: "pp_20_30_rap" });
    const ruim = await restaurarCampoLimiteAction({ obraId: null, tipo: "tolerancia_teor", campo: "zzz" });
    expect(ruim?.ok).toBe(false);
  });

  it("pa_max_c do CAP 50/70 salva e restaura pela calibração (DECISÃO-63)", async () => {
    const s = await salvarCampoLimiteAction({ obraId: null, tipo: "cap_50_70", campo: "pa_max_c", valor: 54, justificativa: "116" });
    expect(s?.ok).toBe(true);
    expect(salvarMock).toHaveBeenCalledTimes(1);
    const r = await restaurarCampoLimiteAction({ obraId: null, tipo: "cap_50_70", campo: "pa_max_c" });
    expect(r?.ok).toBe(true);
    expect(restaurarMock).toHaveBeenCalledWith({ obraId: null, tipo: "cap_50_70", campo: "pa_max_c" });
  });

  it("historicoLimiteAction devolve os itens; tipo inválido devolve lista vazia", async () => {
    historicoMock.mockResolvedValue([{ id: "a1" }]);
    expect(await historicoLimiteAction({ obraId: null, tipo: "meta_gc" })).toEqual([{ id: "a1" }]);
    expect(await historicoLimiteAction({ obraId: null, tipo: "xx" })).toEqual([]);
  });
});

describe("recalcularFichasAbertasAction (T-227 S2.5, em segundo plano)", () => {
  const OBRA = "11111111-1111-4111-8111-111111111111";
  const TENANT = "tenant-1";
  beforeEach(() => {
    [criarJobMock, processarMock, afterMock, listarJobsMock].forEach((m) => m.mockReset());
    criarJobMock.mockResolvedValue({ ok: true, job: { id: "job-1", tenant_id: TENANT, obra_id: OBRA, solicitado_por: "u1" } });
  });

  it("cria o job, agenda o processador com after() e devolve o jobId sem esperar", async () => {
    const r = await recalcularFichasAbertasAction({ obraId: OBRA, tipo: "meta_gc" });
    expect(criarJobMock).toHaveBeenCalledWith({ obraId: OBRA, tipo: "meta_gc" });
    expect(r).toEqual({ ok: true, jobId: "job-1" });
    expect(processarMock).not.toHaveBeenCalled();
    expect(afterMock).toHaveBeenCalledTimes(1);
    await afterMock.mock.calls[0][0]();
    expect(processarMock).toHaveBeenCalledWith(TENANT, "u1");
  });

  it("escopo cliente (obraId null) é aceito", async () => {
    criarJobMock.mockResolvedValue({ ok: true, job: { id: "job-2", tenant_id: TENANT, obra_id: null, solicitado_por: "u1" } });
    expect((await recalcularFichasAbertasAction({ obraId: null, tipo: "meta_gc" })).ok).toBe(true);
  });

  it.each([{ tipo: "xx" }, { obraId: "abc" }])("recusa %j sem criar job", async (over) => {
    const r = await recalcularFichasAbertasAction({ obraId: null, tipo: "meta_gc", ...over } as never);
    expect(r.ok).toBe(false);
    expect(criarJobMock).not.toHaveBeenCalled();
    expect(afterMock).not.toHaveBeenCalled();
  });

  it("recusa do módulo (sem permissão) vira erro e não agenda", async () => {
    criarJobMock.mockResolvedValue({ ok: false, erro: "Sem permissão para pedir o recálculo." });
    const r = await recalcularFichasAbertasAction({ obraId: null, tipo: "meta_gc" });
    expect(r).toEqual({ ok: false, error: "Sem permissão para pedir o recálculo." });
    expect(afterMock).not.toHaveBeenCalled();
  });
});

describe("listarRecalculosAction (T-227 S2.5)", () => {
  const OBRA = "11111111-1111-4111-8111-111111111111";
  beforeEach(() => {
    [listarJobsMock, filaMock, afterMock, processarMock].forEach((m) => m.mockReset());
    filaMock.mockResolvedValue(null);
  });
  it("devolve os jobs recentes do escopo", async () => {
    listarJobsMock.mockResolvedValue([{ id: "j1" }]);
    expect(await listarRecalculosAction({ obraId: OBRA })).toEqual([{ id: "j1" }]);
    expect(listarJobsMock).toHaveBeenCalledWith(OBRA);
  });
  it("obraId inválido: lista vazia, sem consultar", async () => {
    expect(await listarRecalculosAction({ obraId: "abc" })).toEqual([]);
    expect(listarJobsMock).not.toHaveBeenCalled();
  });
  it("fila parada (pendente do usuário e nada rodando vivo): agenda o processador com a identidade de quem está na tela", async () => {
    listarJobsMock.mockResolvedValue([]);
    filaMock.mockResolvedValue({ tenantId: "tenant-1", userId: "u1" });
    await listarRecalculosAction({ obraId: OBRA });
    expect(afterMock).toHaveBeenCalledTimes(1);
    await afterMock.mock.calls[0][0]();
    expect(processarMock).toHaveBeenCalledWith("tenant-1", "u1");
  });
  it("sem fila parada: não agenda nada", async () => {
    listarJobsMock.mockResolvedValue([]);
    await listarRecalculosAction({ obraId: OBRA });
    expect(afterMock).not.toHaveBeenCalled();
  });
  it("erro ao checar a fila não derruba a listagem", async () => {
    listarJobsMock.mockResolvedValue([{ id: "j1" }]);
    filaMock.mockRejectedValue(new Error("banco fora"));
    expect(await listarRecalculosAction({ obraId: OBRA })).toEqual([{ id: "j1" }]);
    expect(afterMock).not.toHaveBeenCalled();
  });
});
