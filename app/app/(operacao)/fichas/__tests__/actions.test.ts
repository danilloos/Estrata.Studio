/**
 * Testes das Server Actions de Fichas (T-40.0).
 *
 * Padrão espelhado em `lotes/__tests__/actions.test.ts`:
 *   - Mocks para @/lib/auth, @/lib/supabase-server, @/lib/ficha/queries,
 *     next/cache.
 *   - FormData construído com `fd.set(...)` para casos determinísticos.
 *   - Helper `expectFailure` para narrowing do union state.
 *
 * Cobre:
 *   - updateFichaStatusAction: caminho feliz, transição proibida, reprovado
 *     sem justificativa (rejeitado pela queries.updateFichaStatus).
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import {
  updateFichaStatusAction,
  devolverFichasEmLoteAction,
  type UpdateFichaStatusState,
  type DevolverFichasState,
} from "../actions";

// Helper de narrowing — `UpdateFichaStatusState` inclui `null`, o que atrapalha o
// acesso direto a `state.error` / `state.fieldErrors`. Este helper afirma
// "é um estado de falha" e refina o tipo para o caller.
function expectFailure(state: UpdateFichaStatusState | DevolverFichasState): {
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
// Mocks — action depende de: auth, supabase-server, queries, next/cache.
// ----------------------------------------------------------------------------

const requireUserMock = vi.fn();
const requireActiveObraMock = vi.fn();
vi.mock("@/lib/auth", () => ({ podeEscrever: vi.fn().mockResolvedValue(true), SO_CONSULTA: "so consulta",
  requireObraDaFicha: () => requireActiveObraMock(),
  podeTransitarFicha: vi.fn().mockResolvedValue(true),
  requireUser: () => requireUserMock(),
  requireActiveObra: () => requireActiveObraMock(),
}));

const createServerClientMock = vi.fn();
vi.mock("@/lib/supabase-server", () => ({
  createServerClient: () => createServerClientMock(),
}));

const updateFichaStatusMock = vi.fn();
vi.mock("@/lib/ficha/queries", () => ({
  updateFichaStatus: (...args: unknown[]) => updateFichaStatusMock(...args),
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
const FICHA_ID = "11111111-1111-1111-1111-111111111111";

function buildStatusFormData(overrides: Record<string, string> = {}): FormData {
  const fd = new FormData();
  fd.set("fichaId", overrides.fichaId ?? FICHA_ID);
  fd.set("novoStatus", overrides.novoStatus ?? "em_coleta");
  if (overrides.justificativa !== undefined)
    fd.set("justificativa", overrides.justificativa);
  if (overrides.parecer !== undefined) fd.set("parecer", overrides.parecer);
  return fd;
}

// ----------------------------------------------------------------------------

describe("updateFichaStatusAction", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    requireUserMock.mockResolvedValue(USER);
    requireActiveObraMock.mockResolvedValue(OBRA_ID);
    updateFichaStatusMock.mockResolvedValue({ id: FICHA_ID });
    revalidatePathMock.mockReturnValue(undefined);
  });

  it("caminho feliz: transição rascunho → em_coleta delega para queries", async () => {
    const fd = buildStatusFormData({ novoStatus: "em_coleta" });

    const state = await updateFichaStatusAction(null, fd);

    expect(state).toEqual({ ok: true, fichaId: FICHA_ID });
    expect(updateFichaStatusMock).toHaveBeenCalledTimes(1);
    // Args: (fichaId, obraId, novoStatus, { justificativa, parecer }).
    // justificativa ausente do FormData → String(null ?? "").trim() = "" →
    // zod `.optional().or(literal("").transform(undefined))` mantém "" porque
    // `.optional()` aceita string como válido (primeira branch vence).
    // parecer tem `.transform((v) => v === "" ? undefined : v)` que converte
    // explicitamente, então vira undefined de fato.
    expect(updateFichaStatusMock).toHaveBeenCalledWith(
      FICHA_ID,
      OBRA_ID,
      "em_coleta",
      expect.objectContaining({
        justificativa: "",
        parecer: undefined,
      })
    );
    expect(revalidatePathMock).toHaveBeenCalledWith("/fichas");
    expect(revalidatePathMock).toHaveBeenCalledWith(`/fichas/${FICHA_ID}`);
  });

  it("S4.11: ficha com lote revalida o detalhe do lote (a média muda)", async () => {
    const LOTE = "22222222-2222-2222-2222-222222222222";
    updateFichaStatusMock.mockResolvedValue({ id: FICHA_ID, loteId: LOTE });
    await updateFichaStatusAction(null, buildStatusFormData({ novoStatus: "em_coleta" }));
    expect(revalidatePathMock).toHaveBeenCalledWith(`/lotes/${LOTE}`);
  });

  it("S4.11: ficha sem lote não revalida /lotes", async () => {
    await updateFichaStatusAction(null, buildStatusFormData({ novoStatus: "em_coleta" }));
    expect(revalidatePathMock.mock.calls.some((c) => String(c[0]).startsWith("/lotes"))).toBe(false);
  });

  it("transição proibida pela state machine: queries rejeita → action retorna error", async () => {
    updateFichaStatusMock.mockResolvedValue({
      error: "Transição não permitida: rascunho → validado (precisa em_ensaio primeiro).",
    });
    const fd = buildStatusFormData({ novoStatus: "validado" });

    const state = await updateFichaStatusAction(null, fd);

    const failure = expectFailure(state);
    expect(failure.error).toMatch(/não permitida/i);
  });

  it("reprovado sem justificativa: queries rejeita com mensagem específica", async () => {
    updateFichaStatusMock.mockResolvedValue({
      error: "Justificativa é obrigatória para reprovação (mínimo 20 caracteres).",
    });
    const fd = buildStatusFormData({
      novoStatus: "reprovado",
      justificativa: "",
    });

    const state = await updateFichaStatusAction(null, fd);

    const failure = expectFailure(state);
    expect(failure.error).toMatch(/justificativa/i);
  });

  it("fichaId não-UUID: zod rejeita com fieldError antes de chamar queries", async () => {
    const fd = buildStatusFormData({
      fichaId: "not-a-uuid",
      novoStatus: "em_coleta",
    });

    const state = await updateFichaStatusAction(null, fd);

    const failure = expectFailure(state);
    expect(failure.fieldErrors?.fichaId).toBeTruthy();
    expect(updateFichaStatusMock).not.toHaveBeenCalled();
  });

  it("novoStatus inválido (fora do enum): zod rejeita com fieldError", async () => {
    const fd = buildStatusFormData({
      novoStatus: "estado_inexistente",
    });

    const state = await updateFichaStatusAction(null, fd);

    const failure = expectFailure(state);
    expect(failure.fieldErrors?.novoStatus).toBeTruthy();
    expect(updateFichaStatusMock).not.toHaveBeenCalled();
  });

  it("validado com parecer técnico: passa parecer para queries", async () => {
    const fd = buildStatusFormData({
      novoStatus: "validado",
      parecer: "aprovado",
    });

    const state = await updateFichaStatusAction(null, fd);

    expect(state).toEqual({ ok: true, fichaId: FICHA_ID });
    expect(updateFichaStatusMock).toHaveBeenCalledWith(
      FICHA_ID,
      OBRA_ID,
      "validado",
      expect.objectContaining({ parecer: "aprovado" })
    );
  });
});

describe("devolverFichasEmLoteAction (T-234)", () => {
  const ID2 = "22222222-2222-2222-2222-222222222222";
  const MOTIVO = "Corpo de prova fora da faixa; repetir o ensaio.";
  function fd(ids: string[], motivo = MOTIVO) {
    const f = new FormData();
    for (const id of ids) f.append("fichaIds", id);
    f.set("justificativa", motivo);
    return f;
  }
  beforeEach(() => {
    vi.clearAllMocks();
    requireUserMock.mockResolvedValue(USER);
    requireActiveObraMock.mockResolvedValue(OBRA_ID);
    updateFichaStatusMock.mockImplementation(async (id: string) => ({ id }));
  });

  it("reprova cada ficha em ensaio com o mesmo motivo e parecer reprovado", async () => {
    const state = await devolverFichasEmLoteAction(null, fd([FICHA_ID, ID2]));
    expect(state).toEqual({ ok: true, devolvidas: 2, falhas: [] });
    expect(updateFichaStatusMock).toHaveBeenCalledTimes(2);
    expect(updateFichaStatusMock).toHaveBeenCalledWith(
      FICHA_ID, OBRA_ID, "reprovado",
      expect.objectContaining({ justificativa: MOTIVO, parecer: "reprovado", apenasDe: "em_ensaio" })
    );
  });

  it("recusa motivo curto sem tocar nenhuma ficha", async () => {
    const state = await devolverFichasEmLoteAction(null, fd([FICHA_ID], "curto"));
    expect(expectFailure(state).error).toMatch(/motivo/i);
    expect(updateFichaStatusMock).not.toHaveBeenCalled();
  });

  it("recusa lista vazia", async () => {
    const state = await devolverFichasEmLoteAction(null, fd([]));
    expect(expectFailure(state).error).toMatch(/selecione/i);
  });

  it("segue adiante quando uma ficha falha e lista a falha", async () => {
    updateFichaStatusMock
      .mockResolvedValueOnce({ error: "Transição exige papel de validador." })
      .mockResolvedValueOnce({ id: ID2 });
    const state = await devolverFichasEmLoteAction(null, fd([FICHA_ID, ID2]));
    expect(state).toEqual({
      ok: true,
      devolvidas: 1,
      falhas: [{ fichaId: FICHA_ID, error: "Transição exige papel de validador." }],
    });
  });

  it("revalida a listagem", async () => {
    await devolverFichasEmLoteAction(null, fd([FICHA_ID]));
    expect(revalidatePathMock).toHaveBeenCalledWith("/fichas");
  });
});
