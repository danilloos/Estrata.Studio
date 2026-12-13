import { describe, it, expect, vi, beforeEach } from "vitest";
import {
  updatePeriodoStatusAction,
  type UpdatePeriodoStatusState,
} from "../actions";

/**
 * updatePeriodoStatusAction (T-29.B) — testes da server action de transição
 * de status do período de medição.
 *
 * Cobre:
 *   - validação zod (UUID inválido, status fora do domínio)
 *   - exigência de justificativa para cancelar / reabrir
 *   - propagção de erro server-side (transição inválida, RLS, etc)
 *   - sucesso com valor_acumulado retornado (fechamento)
 *   - revalidatePath chamado em sucesso
 */

// ----------------------------------------------------------------------------
// Mocks — action depende de: auth, queries (updatePeriodoStatus), next/cache
// ----------------------------------------------------------------------------

const requireUserMock = vi.fn();
const requireActiveObraMock = vi.fn();
const podeReabrirPeriodoMock = vi.fn();
vi.mock("@/lib/auth", () => ({ podeEscrever: vi.fn().mockResolvedValue(true), SO_CONSULTA: "so consulta",
  podeReabrirPeriodo: (obraId: string) => podeReabrirPeriodoMock(obraId),
  requireUser: () => requireUserMock(),
  requireActiveObra: () => requireActiveObraMock(),
}));

const updatePeriodoStatusMock = vi.fn();
vi.mock("@/lib/trecho/producao/queries", () => ({
  createProducaoEtapa: vi.fn(),
}));
vi.mock("@/lib/trecho/periodo/queries", () => ({
  updatePeriodoStatus: (...args: unknown[]) =>
    updatePeriodoStatusMock(...args),
}));

// P4 — fechar_periodo é gate configurável (só a dimensão justificativa;
// gestor já é piso de RLS). Default: sem override, exige_justificativa=true
// (mesmo comportamento hardcoded de antes).
const getGateEfetivoMock = vi.fn(async (_obraId: string | null, _gateCode: string) => ({
  exigeGestor: true,
  exigeJustificativa: true,
}));
vi.mock("@/lib/gate/queries", () => ({
  getGateEfetivo: (obraId: string | null, gateCode: string) => getGateEfetivoMock(obraId, gateCode),
}));

const revalidatePathMock = vi.fn();
vi.mock("next/cache", () => ({
  revalidatePath: (path: string) => revalidatePathMock(path),
}));

// ----------------------------------------------------------------------------
// Fixtures
// ----------------------------------------------------------------------------

const OBRA_ID = "obra-1";
const PERIODO_ID = "22222222-2222-2222-2222-222222222222";

function formData(partial: Record<string, string>): FormData {
  const fd = new FormData();
  for (const [k, v] of Object.entries(partial)) {
    fd.append(k, v);
  }
  return fd;
}

function expectFailure(state: UpdatePeriodoStatusState): {
  error?: string;
  fieldErrors?: Record<string, string>;
} {
  if (state === null || state.ok) {
    throw new Error(
      `esperado estado de falha, recebido: ${JSON.stringify(state)}`
    );
  }
  const { ok: _ok, ...rest } = state;
  return rest;
}

describe("updatePeriodoStatusAction", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    requireUserMock.mockResolvedValue({ id: "user-1" });
    requireActiveObraMock.mockResolvedValue(OBRA_ID);
    podeReabrirPeriodoMock.mockResolvedValue(true);
  });

  // --------------------------------------------------------------------------
  // Validação zod
  // --------------------------------------------------------------------------
  it("rejeita periodoId fora do formato UUID", async () => {
    const fd = formData({
      periodoId: "not-a-uuid",
      novoStatus: "fechado",
    });
    const state = await updatePeriodoStatusAction(null, fd);
    const fail = expectFailure(state);
    expect(fail.fieldErrors?.periodoId).toBeTruthy();
  });

  it("rejeita novoStatus fora do enum (4 valores canônicos)", async () => {
    const fd = formData({
      periodoId: PERIODO_ID,
      novoStatus: "reaberto", // não existe
    });
    const state = await updatePeriodoStatusAction(null, fd);
    const fail = expectFailure(state);
    expect(fail.fieldErrors?.novoStatus).toBeTruthy();
  });

  it("rejeita novoStatus vazio", async () => {
    const fd = formData({ periodoId: PERIODO_ID, novoStatus: "" });
    const state = await updatePeriodoStatusAction(null, fd);
    expect(state).not.toBeNull();
    if (state !== null && !state.ok) {
      expect(state.fieldErrors?.novoStatus).toBeTruthy();
    }
  });

  // --------------------------------------------------------------------------
  // Exigência de justificativa
  // --------------------------------------------------------------------------
  it("exige justificativa para cancelar (≥ 10 caracteres)", async () => {
    const fd = formData({
      periodoId: PERIODO_ID,
      novoStatus: "cancelado",
      justificativa: "curta", // 5 chars — abaixo do mínimo
    });
    const state = await updatePeriodoStatusAction(null, fd);
    const fail = expectFailure(state);
    expect(fail.error).toMatch(/cancelamento/i);
    expect(fail.fieldErrors?.justificativa).toBeTruthy();
    // Update não deve ser chamado quando validação local falha.
    expect(updatePeriodoStatusMock).not.toHaveBeenCalled();
  });

  it("exige justificativa para reabrir (novoStatus=aberto)", async () => {
    const fd = formData({
      periodoId: PERIODO_ID,
      novoStatus: "aberto",
      justificativa: "",
    });
    const state = await updatePeriodoStatusAction(null, fd);
    expectFailure(state);
    expect(updatePeriodoStatusMock).not.toHaveBeenCalled();
  });

  // 2026-08-29: "fechar" entrou na exigência de justificativa (DS §6.3 ação
  // irreversível) — antes era opcional.
  it("exige justificativa para fechar (novoStatus=fechado)", async () => {
    const fd = formData({
      periodoId: PERIODO_ID,
      novoStatus: "fechado",
    });
    const state = await updatePeriodoStatusAction(null, fd);
    const fail = expectFailure(state);
    expect(fail.error).toMatch(/justifique o fechamento/i);
    expect(updatePeriodoStatusMock).not.toHaveBeenCalled();
  });

  it("aceita fechar com justificativa (novoStatus=fechado)", async () => {
    updatePeriodoStatusMock.mockResolvedValue({
      id: PERIODO_ID,
      valor_acumulado: 100,
    });
    const fd = formData({
      periodoId: PERIODO_ID,
      novoStatus: "fechado",
      justificativa: "Produção do mês integralmente medida e conferida.",
    });
    const state = await updatePeriodoStatusAction(null, fd);
    expect(state).toEqual({ ok: true, valor_acumulado: 100 });
  });

  it("NÃO exige justificativa para iniciar fechamento (em_fechamento)", async () => {
    updatePeriodoStatusMock.mockResolvedValue({ id: PERIODO_ID });
    const fd = formData({
      periodoId: PERIODO_ID,
      novoStatus: "em_fechamento",
    });
    const state = await updatePeriodoStatusAction(null, fd);
    expect(state?.ok).toBe(true);
  });

  // --------------------------------------------------------------------------
  // Propagação de erro server-side
  // --------------------------------------------------------------------------
  it("propaga erro de transição inválida retornado por queries", async () => {
    updatePeriodoStatusMock.mockResolvedValue({
      error: "Transição fechado → aberto não é permitida.",
    });
    const fd = formData({
      periodoId: PERIODO_ID,
      novoStatus: "fechado",
      justificativa: "Produção do mês integralmente medida e conferida.",
    });
    const state = await updatePeriodoStatusAction(null, fd);
    const fail = expectFailure(state);
    expect(fail.error).toBe("Transição fechado → aberto não é permitida.");
  });

  it("propaga erro de RLS (acesso negado)", async () => {
    updatePeriodoStatusMock.mockResolvedValue({
      error: "Acesso negado: você não tem permissão nesta obra.",
    });
    const fd = formData({
      periodoId: PERIODO_ID,
      novoStatus: "cancelado",
      justificativa: "Período duplicado — erro de cadastro.",
    });
    const state = await updatePeriodoStatusAction(null, fd);
    const fail = expectFailure(state);
    expect(fail.error).toMatch(/Acesso negado/);
  });

  // --------------------------------------------------------------------------
  // Sucesso + revalidação
  // --------------------------------------------------------------------------
  it("passa periodoId, obraId e novoStatus para updatePeriodoStatus", async () => {
    updatePeriodoStatusMock.mockResolvedValue({ id: PERIODO_ID });
    const fd = formData({
      periodoId: PERIODO_ID,
      novoStatus: "em_fechamento",
    });
    await updatePeriodoStatusAction(null, fd);

    // T-272 F7: 4º argumento = justificativa ("" quando a transição não manda texto).
    expect(updatePeriodoStatusMock).toHaveBeenCalledWith(
      PERIODO_ID,
      OBRA_ID,
      "em_fechamento",
      ""
    );
  });

  // --------------------------------------------------------------------------
  // T-272 F7 (DECISÃO-109/114) — reabrir período: só admin/gestor, com justificativa gravada
  // --------------------------------------------------------------------------
  describe("reabrir período (T-272 F7)", () => {
    const JUST = "Erro de medição na base do trecho";

    it("gestor/admin com justificativa: passa o texto para updatePeriodoStatus", async () => {
      updatePeriodoStatusMock.mockResolvedValue({ id: PERIODO_ID });
      const state = await updatePeriodoStatusAction(
        null,
        formData({ periodoId: PERIODO_ID, novoStatus: "aberto", justificativa: JUST })
      );
      expect(state?.ok).toBe(true);
      expect(podeReabrirPeriodoMock).toHaveBeenCalledWith(OBRA_ID);
      expect(updatePeriodoStatusMock).toHaveBeenCalledWith(PERIODO_ID, OBRA_ID, "aberto", JUST);
    });

    it("quem não é admin nem gestor é recusado antes de qualquer escrita", async () => {
      podeReabrirPeriodoMock.mockResolvedValue(false);
      const state = await updatePeriodoStatusAction(
        null,
        formData({ periodoId: PERIODO_ID, novoStatus: "aberto", justificativa: JUST })
      );
      const fail = expectFailure(state);
      expect(fail.error).toMatch(/admin do cliente ou o gestor/i);
      expect(updatePeriodoStatusMock).not.toHaveBeenCalled();
    });

    it("justificativa com menos de 10 caracteres não passa", async () => {
      const state = await updatePeriodoStatusAction(
        null,
        formData({ periodoId: PERIODO_ID, novoStatus: "aberto", justificativa: "123456789" })
      );
      expect(expectFailure(state).fieldErrors?.justificativa).toBeTruthy();
      expect(updatePeriodoStatusMock).not.toHaveBeenCalled();
    });

    it("destino que não é aberto não consulta a permissão de reabrir", async () => {
      updatePeriodoStatusMock.mockResolvedValue({ id: PERIODO_ID });
      await updatePeriodoStatusAction(null, formData({ periodoId: PERIODO_ID, novoStatus: "em_fechamento" }));
      expect(podeReabrirPeriodoMock).not.toHaveBeenCalled();
    });
  });

  it("em sucesso, retorna { ok: true } e chama revalidatePath", async () => {
    updatePeriodoStatusMock.mockResolvedValue({
      id: PERIODO_ID,
      valor_acumulado: 987.65,
    });
    const fd = formData({
      periodoId: PERIODO_ID,
      novoStatus: "fechado",
      justificativa: "Produção do mês integralmente medida e conferida.",
    });
    const state = await updatePeriodoStatusAction(null, fd);

    expect(state).toEqual({ ok: true, valor_acumulado: 987.65 });
    expect(revalidatePathMock).toHaveBeenCalledWith(
      `/producao/${PERIODO_ID}`
    );
  });

  // --------------------------------------------------------------------------
  // P4 — gate fechar_periodo (só a dimensão justificativa; gestor é piso de RLS)
  // --------------------------------------------------------------------------

  describe("gate fechar_periodo (P4)", () => {
    it("gate desliga exige_justificativa: fechar sem justificativa passa", async () => {
      getGateEfetivoMock.mockResolvedValueOnce({ exigeGestor: true, exigeJustificativa: false });
      updatePeriodoStatusMock.mockResolvedValue({ id: PERIODO_ID, valor_acumulado: 100 });

      const fd = formData({ periodoId: PERIODO_ID, novoStatus: "fechado", justificativa: "" });
      const state = await updatePeriodoStatusAction(null, fd);

      expect(state).toEqual({ ok: true, valor_acumulado: 100 });
    });

    it("cancelar continua exigindo justificativa hardcoded (não consulta o gate)", async () => {
      const fd = formData({ periodoId: PERIODO_ID, novoStatus: "cancelado", justificativa: "" });
      const state = await updatePeriodoStatusAction(null, fd);

      const failure = expectFailure(state);
      expect(failure.error).toBeTruthy();
      expect(getGateEfetivoMock).not.toHaveBeenCalled();
    });
  });
});
