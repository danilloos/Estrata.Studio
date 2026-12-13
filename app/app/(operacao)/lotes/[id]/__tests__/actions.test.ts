import { describe, it, expect, vi, beforeEach } from "vitest";
import {
  updateLoteStatusAction,
  type UpdateLoteStatusState,
} from "../actions";

/**
 * Helper de narrowing — `UpdateLoteStatusState` inclui `null`, o que
 * atrapalha o acesso direto a `state.error` / `state.fieldErrors`. Este
 * helper afirma "é um estado de falha" e refina o tipo para o caller.
 */
function expectFailure(state: UpdateLoteStatusState): {
  error?: string;
  fieldErrors?: Record<string, string>;
} {
  if (state === null || state.ok) {
    throw new Error(`esperado estado de falha, recebido: ${JSON.stringify(state)}`);
  }
  const { ok: _ok, ...rest } = state;
  return rest;
}

// ----------------------------------------------------------------------------
// Mocks — action depende de: auth, queries (getLoteById, updateLoteStatus),
// next/cache. Não mockamos supabase-server diretamente (vem indireto via
// queries).
// ----------------------------------------------------------------------------

const requireUserMock = vi.fn();
const requireActiveObraMock = vi.fn();
vi.mock("@/lib/auth", () => ({ podeEscrever: vi.fn().mockResolvedValue(true), SO_CONSULTA: "so consulta",
  requireUser: () => requireUserMock(),
  requireActiveObra: () => requireActiveObraMock(),
  resolveUserContext: (supabase: unknown, userId: string, obraId: string) =>
    resolveUserContextMock(supabase, userId, obraId),
}));

const getLoteByIdMock = vi.fn();
const updateLoteStatusMock = vi.fn();
vi.mock("@/lib/lote/detalhe/queries", () => ({
  getLoteById: (...args: unknown[]) => getLoteByIdMock(...args),
  updateLoteStatus: (...args: unknown[]) => updateLoteStatusMock(...args),
}));

// P4 — bloquear_lote é gate configurável. Default: sem override (mesmo
// comportamento hardcoded de antes — exige_gestor=false, exige_justificativa=true).
const getGateEfetivoMock = vi.fn(async (_obraId: string | null, _gateCode: string) => ({
  exigeGestor: false,
  exigeJustificativa: true,
}));
vi.mock("@/lib/gate/queries", () => ({
  getGateEfetivo: (obraId: string | null, gateCode: string) => getGateEfetivoMock(obraId, gateCode),
}));

const resolveUserContextMock = vi.fn(async (_supabase: unknown, _userId: string, _obraId: string) => ({
  is_tenant_admin: false,
  is_gestor_obra: false,
}));
vi.mock("@/lib/supabase-server", () => ({
  createServerClient: async () => ({}),
}));

const revalidatePathMock = vi.fn();
vi.mock("next/cache", () => ({
  revalidatePath: (path: string) => revalidatePathMock(path),
}));

// ----------------------------------------------------------------------------
// Fixtures
// ----------------------------------------------------------------------------

const USER = { id: "user-1" };
const OBRA_ID = "obra-1";
const LOTE_ID = "44444444-4444-4444-8444-444444444444";

/**
 * Constrói um lote mínimo para o teste. Defaults cobrem todos os campos
 * usados pela action (id + status). Outros campos são irrelevantes para
 * a lógica testada.
 */
function buildLote(overrides: { id?: string; status?: string } = {}) {
  return {
    id: overrides.id ?? LOTE_ID,
    ticket: "L-2026-001",
    data_usinagem: "2026-07-15",
    quantidade_usinada_t: 80,
    status: overrides.status ?? "rascunho",
    dosagem_id: "pd-1",
    dosagem_numero: "PD-001",
    tipo_ligante: "CAP 50/70",
    teor_ligante_alvo: 5.0,
    teor_ligante_aferido: null,
    teor_rap_aferido: null,
    nfe_id: null,
    nfe_numero: null,
    observacao: null,
    criado_em: "2026-07-15T10:00:00Z",
    usina: null,
    temperatura_mistura: null,
    temperatura_ambiente: null,
    placa_caminhao: null,
    rodovia: null,
    km: null,
    atualizado_em: null,
    criado_por: null,
  };
}

function buildFormData(overrides: {
  loteId?: string;
  novoStatus?: string;
  justificativa?: string;
} = {}): FormData {
  const fd = new FormData();
  fd.set("loteId", overrides.loteId ?? LOTE_ID);
  fd.set("novoStatus", overrides.novoStatus ?? "valido");
  if (overrides.justificativa !== undefined) {
    fd.set("justificativa", overrides.justificativa);
  }
  return fd;
}

describe("updateLoteStatusAction", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    requireUserMock.mockResolvedValue(USER);
    requireActiveObraMock.mockResolvedValue(OBRA_ID);
    getLoteByIdMock.mockResolvedValue(buildLote());
    updateLoteStatusMock.mockResolvedValue({ ok: true });
    revalidatePathMock.mockReturnValue(undefined);
  });

  // --------------------------------------------------------------------------
  // Caminho feliz — transições permitidas
  // --------------------------------------------------------------------------

  it("rascunho → valido: aceita sem justificativa, chama updateLoteStatus, revalida", async () => {
    getLoteByIdMock.mockResolvedValue(buildLote({ status: "rascunho" }));

    const state = await updateLoteStatusAction(null, buildFormData({ novoStatus: "valido" }));

    expect(state).toEqual({ ok: true });
    expect(updateLoteStatusMock).toHaveBeenCalledTimes(1);
    expect(updateLoteStatusMock).toHaveBeenCalledWith(
      LOTE_ID,
      OBRA_ID,
      "valido",
      null // sem justificativa (não exigida)
    );
    expect(revalidatePathMock).toHaveBeenCalledWith("/lotes");
    expect(revalidatePathMock).toHaveBeenCalledWith(`/lotes/${LOTE_ID}`);
  });

  it("rascunho → bloqueado: exige justificativa, propaga para updateLoteStatus", async () => {
    getLoteByIdMock.mockResolvedValue(buildLote({ status: "rascunho" }));

    const state = await updateLoteStatusAction(
      null,
      buildFormData({
        novoStatus: "bloqueado",
        justificativa: "Teor aferido 0,42 p.p. acima do projetado.",
      })
    );

    expect(state).toEqual({ ok: true });
    expect(updateLoteStatusMock).toHaveBeenCalledWith(
      LOTE_ID,
      OBRA_ID,
      "bloqueado",
      "Teor aferido 0,42 p.p. acima do projetado."
    );
  });

  it("bloqueado → liberado: exige justificativa, propaga", async () => {
    getLoteByIdMock.mockResolvedValue(buildLote({ status: "bloqueado" }));

    const state = await updateLoteStatusAction(
      null,
      buildFormData({
        novoStatus: "liberado",
        justificativa: "Liberação autorizada pela engenharia — ver relatório.",
      })
    );

    expect(state).toEqual({ ok: true });
    expect(updateLoteStatusMock).toHaveBeenCalledWith(
      LOTE_ID,
      OBRA_ID,
      "liberado",
      "Liberação autorizada pela engenharia — ver relatório."
    );
  });

  it("bloqueado → valido: não exige justificativa (passa null)", async () => {
    getLoteByIdMock.mockResolvedValue(buildLote({ status: "bloqueado" }));

    const state = await updateLoteStatusAction(
      null,
      buildFormData({ novoStatus: "valido" })
    );

    expect(state).toEqual({ ok: true });
    expect(updateLoteStatusMock).toHaveBeenCalledWith(
      LOTE_ID,
      OBRA_ID,
      "valido",
      null
    );
  });

  // --------------------------------------------------------------------------
  // Validações de forma (FormData inválido)
  // --------------------------------------------------------------------------

  it("FormData sem loteId: retorna erro antes de consultar DB", async () => {
    const fd = new FormData();
    fd.set("novoStatus", "valido");

    const state = await updateLoteStatusAction(null, fd);

    const failure = expectFailure(state);
    expect(failure.error).toMatch(/ID do lote ausente/i);
    expect(getLoteByIdMock).not.toHaveBeenCalled();
  });

  it("FormData com novoStatus inválido (fora do enum): retorna erro", async () => {
    const state = await updateLoteStatusAction(
      null,
      buildFormData({ novoStatus: "atencao" }) // não está no enum DB
    );

    const failure = expectFailure(state);
    expect(failure.error).toMatch(/status inválido/i);
    expect(getLoteByIdMock).not.toHaveBeenCalled();
  });

  it("FormData com novoStatus vazio: retorna erro", async () => {
    const state = await updateLoteStatusAction(
      null,
      buildFormData({ novoStatus: "" })
    );

    const failure = expectFailure(state);
    expect(failure.error).toMatch(/status inválido/i);
  });

  // --------------------------------------------------------------------------
  // Lote não encontrado (RLS ou id inexistente)
  // --------------------------------------------------------------------------

  it("getLoteById retorna null (RLS bloqueou ou id inexistente): retorna erro 'não encontrado'", async () => {
    getLoteByIdMock.mockResolvedValue(null);

    const state = await updateLoteStatusAction(null, buildFormData());

    const failure = expectFailure(state);
    expect(failure.error).toMatch(/não encontrado/i);
    expect(updateLoteStatusMock).not.toHaveBeenCalled();
  });

  // --------------------------------------------------------------------------
  // Máquina de estados — transições proibidas
  // --------------------------------------------------------------------------

  it("transição proibida (valido → liberado, pula bloqueado): retorna erro", async () => {
    getLoteByIdMock.mockResolvedValue(buildLote({ status: "valido" }));

    const state = await updateLoteStatusAction(
      null,
      buildFormData({ novoStatus: "liberado" })
    );

    const failure = expectFailure(state);
    expect(failure.error).toMatch(/não permitida/i);
    expect(updateLoteStatusMock).not.toHaveBeenCalled();
  });

  it("transição terminal→qualquer (liberado → valido): retorna erro", async () => {
    getLoteByIdMock.mockResolvedValue(buildLote({ status: "liberado" }));

    const state = await updateLoteStatusAction(
      null,
      buildFormData({ novoStatus: "valido" })
    );

    const failure = expectFailure(state);
    expect(failure.error).toMatch(/não permitida/i);
  });

  it("transição inválida (valido → rascunho, voltar): retorna erro", async () => {
    getLoteByIdMock.mockResolvedValue(buildLote({ status: "valido" }));

    const state = await updateLoteStatusAction(
      null,
      buildFormData({ novoStatus: "rascunho" })
    );

    const failure = expectFailure(state);
    expect(failure.error).toMatch(/não permitida/i);
  });

  // --------------------------------------------------------------------------
  // Justificativa obrigatória
  // --------------------------------------------------------------------------

  it("rascunho → bloqueado sem justificativa: retorna erro + fieldError", async () => {
    getLoteByIdMock.mockResolvedValue(buildLote({ status: "rascunho" }));

    const state = await updateLoteStatusAction(
      null,
      buildFormData({ novoStatus: "bloqueado", justificativa: "" })
    );

    const failure = expectFailure(state);
    expect(failure.error).toMatch(/justificativa/i);
    expect(failure.fieldErrors?.justificativa).toBeTruthy();
    expect(updateLoteStatusMock).not.toHaveBeenCalled();
  });

  it("rascunho → bloqueado com justificativa curta (<10 chars): retorna erro", async () => {
    getLoteByIdMock.mockResolvedValue(buildLote({ status: "rascunho" }));

    const state = await updateLoteStatusAction(
      null,
      buildFormData({ novoStatus: "bloqueado", justificativa: "curta" })
    );

    const failure = expectFailure(state);
    expect(failure.error).toMatch(/mínimo 10 caracteres/i);
    expect(updateLoteStatusMock).not.toHaveBeenCalled();
  });

  it("bloqueado → liberado sem justificativa: retorna erro", async () => {
    getLoteByIdMock.mockResolvedValue(buildLote({ status: "bloqueado" }));

    const state = await updateLoteStatusAction(
      null,
      buildFormData({ novoStatus: "liberado", justificativa: "" })
    );

    const failure = expectFailure(state);
    expect(failure.error).toMatch(/justificativa/i);
    expect(updateLoteStatusMock).not.toHaveBeenCalled();
  });

  // --------------------------------------------------------------------------
  // Erros propagados da query (DB/RLS)
  // --------------------------------------------------------------------------

  it("updateLoteStatus retorna error (RLS): propaga mensagem traduzida", async () => {
    updateLoteStatusMock.mockResolvedValue({
      ok: false,
      error: "Acesso negado: você não tem permissão nesta obra.",
    });

    const state = await updateLoteStatusAction(null, buildFormData());

    const failure = expectFailure(state);
    expect(failure.error).toMatch(/Acesso negado/);
    // Mesmo em erro, NÃO revalida — cache mantém estado anterior.
    expect(revalidatePathMock).not.toHaveBeenCalled();
  });

  it("updateLoteStatus retorna error (lote não encontrado no UPDATE — race): propaga", async () => {
    // Edge case: getLoteById achou o lote, mas entre o GET e o UPDATE o lote
    // foi deletado por outro usuário. updateLoteStatus retorna rowCount=0.
    updateLoteStatusMock.mockResolvedValue({
      ok: false,
      error: "Lote não encontrado nesta obra.",
    });

    const state = await updateLoteStatusAction(null, buildFormData());

    const failure = expectFailure(state);
    expect(failure.error).toMatch(/não encontrado/i);
  });

  // --------------------------------------------------------------------------
  // Justificativa — sanidade (não exigida em transições OK)
  // --------------------------------------------------------------------------

  it("rascunho → valido: justificativa preenchida é ignorada (passa null)", async () => {
    getLoteByIdMock.mockResolvedValue(buildLote({ status: "rascunho" }));

    // Usuario preencheu justificativa por engano, mas para valido ela não é exigida
    await updateLoteStatusAction(
      null,
      buildFormData({
        novoStatus: "valido",
        justificativa: "Texto qualquer que deveria ser ignorado.",
      })
    );

    expect(updateLoteStatusMock).toHaveBeenCalledWith(
      LOTE_ID,
      OBRA_ID,
      "valido",
      null // justificativa descartada — não exigida
    );
  });

  // --------------------------------------------------------------------------
  // P4 — gate bloquear_lote (capacidade nova: gestor configurável)
  // --------------------------------------------------------------------------

  describe("gate bloquear_lote (P4)", () => {
    it("exige_gestor=true + usuário sem papel: bloqueia com erro, sem tocar updateLoteStatus", async () => {
      getGateEfetivoMock.mockResolvedValueOnce({ exigeGestor: true, exigeJustificativa: true });
      resolveUserContextMock.mockResolvedValueOnce({ is_tenant_admin: false, is_gestor_obra: false });
      getLoteByIdMock.mockResolvedValue(buildLote({ status: "rascunho" }));

      const state = await updateLoteStatusAction(
        null,
        buildFormData({ novoStatus: "bloqueado", justificativa: "Motivo técnico válido aqui." })
      );

      const failure = expectFailure(state);
      expect(failure.error).toMatch(/gestor/i);
      expect(updateLoteStatusMock).not.toHaveBeenCalled();
    });

    it("exige_gestor=true + usuário é gestor da obra: permite", async () => {
      getGateEfetivoMock.mockResolvedValueOnce({ exigeGestor: true, exigeJustificativa: true });
      resolveUserContextMock.mockResolvedValueOnce({ is_tenant_admin: false, is_gestor_obra: true });
      getLoteByIdMock.mockResolvedValue(buildLote({ status: "rascunho" }));

      const state = await updateLoteStatusAction(
        null,
        buildFormData({ novoStatus: "bloqueado", justificativa: "Motivo técnico válido aqui." })
      );

      expect(state).toEqual({ ok: true });
      expect(updateLoteStatusMock).toHaveBeenCalled();
    });

    it("exige_gestor=false (default): qualquer usuário bloqueia — comportamento hoje preservado", async () => {
      getGateEfetivoMock.mockResolvedValueOnce({ exigeGestor: false, exigeJustificativa: true });
      getLoteByIdMock.mockResolvedValue(buildLote({ status: "rascunho" }));

      const state = await updateLoteStatusAction(
        null,
        buildFormData({ novoStatus: "bloqueado", justificativa: "Motivo técnico válido aqui." })
      );

      expect(state).toEqual({ ok: true });
      expect(resolveUserContextMock).not.toHaveBeenCalled();
    });

    it("gate desliga exige_justificativa pra bloquear_lote: transição passa sem justificativa", async () => {
      getGateEfetivoMock.mockResolvedValueOnce({ exigeGestor: false, exigeJustificativa: false });
      getLoteByIdMock.mockResolvedValue(buildLote({ status: "rascunho" }));

      const state = await updateLoteStatusAction(
        null,
        buildFormData({ novoStatus: "bloqueado", justificativa: "" })
      );

      expect(state).toEqual({ ok: true });
      expect(updateLoteStatusMock).toHaveBeenCalledWith(LOTE_ID, OBRA_ID, "bloqueado", null);
    });

    it("bloqueado → liberado não consulta o gate bloquear_lote (é outra ação)", async () => {
      getLoteByIdMock.mockResolvedValue(buildLote({ status: "bloqueado" }));

      await updateLoteStatusAction(
        null,
        buildFormData({ novoStatus: "liberado", justificativa: "Liberado por decisão de engenharia." })
      );

      expect(getGateEfetivoMock).not.toHaveBeenCalled();
    });
  });
});

// T-224 F4 (item 14): a action é endpoint público — forma validada por zod.
describe("T-224 F4 updateLoteStatusAction — entrada", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    requireUserMock.mockResolvedValue(USER);
    requireActiveObraMock.mockResolvedValue(OBRA_ID);
    getLoteByIdMock.mockResolvedValue(buildLote({ status: "valido" }));
    updateLoteStatusMock.mockResolvedValue({ ok: true });
  });

  it("recusa loteId que não é uuid sem ir ao banco", async () => {
    const r = await updateLoteStatusAction(null, buildFormData({ loteId: "1 or 1=1" }));
    expect(r).toMatchObject({ ok: false });
    expect(getLoteByIdMock).not.toHaveBeenCalled();
  });

  it("recusa justificativa acima de 2000 caracteres", async () => {
    const r = await updateLoteStatusAction(
      null,
      buildFormData({ novoStatus: "bloqueado", justificativa: "x".repeat(2001) })
    );
    expect(r).toMatchObject({ ok: false });
    expect(updateLoteStatusMock).not.toHaveBeenCalled();
  });
});
