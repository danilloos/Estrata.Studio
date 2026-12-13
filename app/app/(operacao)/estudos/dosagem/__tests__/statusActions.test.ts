import { describe, it, expect, vi, beforeEach } from "vitest";
import {
  updateDosagemStatusAction,
  type DosagemStatusActionState,
} from "../actions";

function expectFailure(state: DosagemStatusActionState): {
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
// Mocks
// ----------------------------------------------------------------------------

const USER = { id: "user-1" };
const OBRA_ID = "obra-1";
const DOSAGEM_ID = "dos-1";
// Projeto da dosagem, de propósito diferente do projeto da obra ativa ("projeto-1").
const PROJETO_DOSAGEM = "projeto-da-dosagem";

const requireUserMock = vi.fn();
const getActiveObraContextMock = vi.fn();
const podeAprovarDosagemMock = vi.fn(async () => false);
vi.mock("@/lib/auth", () => ({ podeEscrever: vi.fn().mockResolvedValue(true), SO_CONSULTA: "so consulta",
  requireUser: () => requireUserMock(),
  getActiveObraContext: () => getActiveObraContextMock(),
  podeAprovarDosagem: () => podeAprovarDosagemMock(),
}));

const getDosagemByIdMock = vi.fn();
const updateDosagemStatusMock = vi.fn();
const createDosagemMock = vi.fn();
const updateDosagemMock = vi.fn();
vi.mock("@/lib/projeto_dosagem/queries", () => ({
  getDosagemById: (...args: unknown[]) => getDosagemByIdMock(...args),
  updateDosagemStatus: (...args: unknown[]) => updateDosagemStatusMock(...args),
  createDosagem: (...args: unknown[]) => createDosagemMock(...args),
  updateDosagem: (...args: unknown[]) => updateDosagemMock(...args),
}));

const getGateEfetivoMock = vi.fn(async (_obraId: string | null, _gateCode: string) => ({
  exigeGestor: true,
  exigeJustificativa: false,
}));
vi.mock("@/lib/gate/queries", () => ({
  getGateEfetivo: (obraId: string | null, gateCode: string) => getGateEfetivoMock(obraId, gateCode),
}));


const revalidatePathMock = vi.fn();
vi.mock("next/cache", () => ({
  revalidatePath: (path: string) => revalidatePathMock(path),
}));

function buildDosagem(overrides: Partial<{ status: string }> = {}) {
  return {
    id: DOSAGEM_ID,
    project_id: PROJETO_DOSAGEM,
    numero: "DOS-1",
    tipo_ligante: "CAP 50/70",
    faixa: null,
    teor_ligante_alvo: 5,
    teor_rap_alvo: 0,
    temperatura_alvo: null,
    mistura_tipo: null,
    status: "valido",
    ativo: true,
    criado_em: "2026-01-01",
    aprovado_por: null,
    aprovado_em: null,
    justificativa: null,
    componentes: [],
    ...overrides,
  };
}

function buildFormData(partial: Record<string, string>): FormData {
  const fd = new FormData();
  fd.set("id", DOSAGEM_ID);
  for (const [k, v] of Object.entries(partial)) fd.set(k, v);
  return fd;
}

beforeEach(() => {
  vi.clearAllMocks();
  requireUserMock.mockResolvedValue(USER);
  getActiveObraContextMock.mockResolvedValue({ obraId: OBRA_ID, projetoId: "projeto-1" });
  getDosagemByIdMock.mockResolvedValue(buildDosagem());
  updateDosagemStatusMock.mockResolvedValue({ ok: true });
  getGateEfetivoMock.mockResolvedValue({ exigeGestor: true, exigeJustificativa: false });
  podeAprovarDosagemMock.mockResolvedValue(false);
});

describe("updateDosagemStatusAction", () => {
  it("id ausente: retorna erro sem consultar nada", async () => {
    const fd = new FormData();
    fd.set("novoStatus", "aprovado");
    const state = await updateDosagemStatusAction(null, fd);
    expect(expectFailure(state).error).toMatch(/inválida/i);
    expect(getDosagemByIdMock).not.toHaveBeenCalled();
  });

  it("status fora do domínio: retorna erro", async () => {
    const state = await updateDosagemStatusAction(
      null,
      buildFormData({ novoStatus: "xyz" })
    );
    expect(expectFailure(state).error).toMatch(/inválido/i);
  });

  it("valido → aprovado, sem ser admin do cliente (gestor também não aprova): bloqueia", async () => {
    const state = await updateDosagemStatusAction(
      null,
      buildFormData({ novoStatus: "aprovado" })
    );
    expect(expectFailure(state).error).toBe("Aprovar dosagem exige admin do cliente.");
    expect(podeAprovarDosagemMock).toHaveBeenCalledTimes(1);
    expect(updateDosagemStatusMock).not.toHaveBeenCalled();
  });

  it("valido → aprovado, com admin do cliente: aprova sem justificativa (default exigeJustificativa=false)", async () => {
    podeAprovarDosagemMock.mockResolvedValue(true);
    const state = await updateDosagemStatusAction(
      null,
      buildFormData({ novoStatus: "aprovado" })
    );
    expect(state).toEqual({ ok: true });
    expect(updateDosagemStatusMock).toHaveBeenCalledWith(DOSAGEM_ID, "aprovado", null);
  });

  it("gate.exigeGestor=false NÃO libera quem não é admin: a permissão não é mais configurável (0161)", async () => {
    getGateEfetivoMock.mockResolvedValue({ exigeGestor: false, exigeJustificativa: false });
    const state = await updateDosagemStatusAction(
      null,
      buildFormData({ novoStatus: "aprovado" })
    );
    expect(expectFailure(state).error).toMatch(/admin do cliente/i);
    expect(updateDosagemStatusMock).not.toHaveBeenCalled();
  });

  it("gate.exigeJustificativa=true exige justificativa mínima de 10 chars", async () => {
    podeAprovarDosagemMock.mockResolvedValue(true);
    getGateEfetivoMock.mockResolvedValue({ exigeGestor: false, exigeJustificativa: true });
    const state = await updateDosagemStatusAction(
      null,
      buildFormData({ novoStatus: "aprovado", justificativa: "curta" })
    );
    expect(expectFailure(state).error).toMatch(/justificativa/i);
    expect(updateDosagemStatusMock).not.toHaveBeenCalled();
  });

  it("valido → obsoleto sempre exige justificativa (não é gate)", async () => {
    const state = await updateDosagemStatusAction(
      null,
      buildFormData({ novoStatus: "obsoleto", justificativa: "" })
    );
    expect(expectFailure(state).error).toMatch(/justificativa/i);
    expect(getGateEfetivoMock).not.toHaveBeenCalled();
  });

  it("valido → rascunho (transição inexistente na máquina): erro, sem checar gate", async () => {
    const state = await updateDosagemStatusAction(
      null,
      buildFormData({ novoStatus: "rascunho" })
    );
    expect(expectFailure(state).error).toMatch(/não é permitida/i);
    expect(getGateEfetivoMock).not.toHaveBeenCalled();
  });

  it("sucesso: revalida /estudos e /estudos/dosagem/[id]", async () => {
    podeAprovarDosagemMock.mockResolvedValue(true);
    await updateDosagemStatusAction(null, buildFormData({ novoStatus: "aprovado" }));
    expect(revalidatePathMock).toHaveBeenCalledWith("/estudos");
    expect(revalidatePathMock).toHaveBeenCalledWith(`/estudos/dosagem/${DOSAGEM_ID}`);
  });
});
