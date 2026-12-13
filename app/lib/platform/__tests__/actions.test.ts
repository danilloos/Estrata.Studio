import { describe, it, expect, vi, beforeEach } from "vitest";
import { assumeTenantAction, returnToOwnTenantAction, trocarClienteAction } from "../actions";

// T-209b (SPECS §Master-Admin §12): o cliente assumido vive num cookie por
// navegador (vira o header X-Cliente-Assumido), não numa coluna por usuário. A RPC
// `platform_assumir_tenant` só VALIDA (Master + cliente ativo) e grava o "último".

const getUserMock = vi.fn();
const rpcMock = vi.fn();
const clearObraMock = vi.fn();
const ctxMock = vi.fn();
const setClienteMock = vi.fn();
const clearClienteMock = vi.fn();
const assuncaoIdMock = vi.fn();
const MOTIVO = { tipo: "suporte_cliente" as const };
const ASSUNCAO_NOVA = "44444444-4444-4444-4444-444444444444";
const ASSUNCAO_ANTIGA = "55555555-5555-5555-5555-555555555555";

const TENANT_ID = "11111111-1111-1111-1111-111111111111";
const USER_ID = "22222222-2222-2222-2222-222222222222";
const ORIGEM_ID = "33333333-3333-3333-3333-333333333333";

vi.mock("@/lib/supabase-server", () => ({
  createServerClient: () =>
    Promise.resolve({
      auth: { getUser: getUserMock },
      rpc: rpcMock,
    }),
}));

vi.mock("@/lib/auth", () => ({ clearActiveObraId: () => clearObraMock() }));
vi.mock("../queries", () => ({ getPlatformContexto: () => ctxMock() }));
vi.mock("../cliente_cookie", () => ({
  setClienteAssumido: (...a: unknown[]) => setClienteMock(...a),
  clearClienteAssumido: () => clearClienteMock(),
  getAssuncaoId: () => assuncaoIdMock(),
}));

vi.mock("@/lib/logger", () => ({
  logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() },
}));

describe("assumeTenantAction", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getUserMock.mockResolvedValue({ data: { user: { id: USER_ID } } });
    rpcMock.mockResolvedValue({ data: ASSUNCAO_NOVA, error: null });
    assuncaoIdMock.mockResolvedValue(null);
  });

  it("rejeita tenantId com formato inválido", async () => {
    const result = await assumeTenantAction("not-a-uuid", MOTIVO);
    expect(result.ok).toBe(false);
    expect(result.error).toMatch(/inválido/);
    expect(rpcMock).not.toHaveBeenCalled();
    expect(setClienteMock).not.toHaveBeenCalled();
  });

  it("rejeita sem usuário autenticado", async () => {
    getUserMock.mockResolvedValue({ data: { user: null } });
    const result = await assumeTenantAction(TENANT_ID, MOTIVO);
    expect(result.ok).toBe(false);
    expect(result.error).toMatch(/autenticado/);
    expect(rpcMock).not.toHaveBeenCalled();
    expect(setClienteMock).not.toHaveBeenCalled();
  });

  it("valida pela RPC e só então grava o cookie do cliente assumido", async () => {
    const result = await assumeTenantAction(TENANT_ID, MOTIVO);
    expect(result.ok).toBe(true);
    expect(rpcMock).toHaveBeenCalledWith("platform_assumir_tenant", {
      p_tenant_id: TENANT_ID,
      p_motivo_tipo: "suporte_cliente",
      p_motivo_texto: null,
    });
    expect(setClienteMock).toHaveBeenCalledWith(TENANT_ID, ASSUNCAO_NOVA);
  });

  it("T-262: motivo 'outro' sem texto é recusado sem chamar o banco", async () => {
    const r = await assumeTenantAction(TENANT_ID, { tipo: "outro" });
    expect(r.ok).toBe(false);
    expect(rpcMock).not.toHaveBeenCalled();
  });

  it("T-262: trocar de cliente fecha a assunção anterior como 'trocou' depois de abrir a nova", async () => {
    assuncaoIdMock.mockResolvedValue(ASSUNCAO_ANTIGA);
    await assumeTenantAction(TENANT_ID, { tipo: "outro", texto: "x" });
    expect(rpcMock.mock.calls.map((c) => c[0])).toEqual(["platform_assumir_tenant", "platform_assuncao_encerrar"]);
    expect(rpcMock).toHaveBeenLastCalledWith("platform_assuncao_encerrar", { p_id: ASSUNCAO_ANTIGA, p_tipo: "trocou" });
  });

  it("traduz recusa de não-admin (42501) e não grava cookie", async () => {
    rpcMock.mockResolvedValue({ data: null, error: { code: "42501", message: "x" } });
    const result = await assumeTenantAction(TENANT_ID, MOTIVO);
    expect(result.ok).toBe(false);
    expect(result.error).toMatch(/administradores de plataforma/);
    expect(setClienteMock).not.toHaveBeenCalled();
  });

  it("traduz tenant inexistente/inativo (P0002) e não grava cookie", async () => {
    rpcMock.mockResolvedValue({ data: null, error: { code: "P0002", message: "x" } });
    const result = await assumeTenantAction(TENANT_ID, MOTIVO);
    expect(result.ok).toBe(false);
    expect(result.error).toMatch(/inexistente ou inativo/);
    expect(setClienteMock).not.toHaveBeenCalled();
  });
});

describe("returnToOwnTenantAction", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getUserMock.mockResolvedValue({ data: { user: { id: USER_ID } } });
    rpcMock.mockResolvedValue({ data: null, error: null });
  });

  it("sem assunção aberta só apaga o cookie deste navegador — nenhuma RPC", async () => {
    assuncaoIdMock.mockResolvedValue(null);
    const result = await returnToOwnTenantAction();
    expect(result.ok).toBe(true);
    expect(clearClienteMock).toHaveBeenCalledOnce();
    expect(rpcMock).not.toHaveBeenCalled();
  });

  it("T-262: com assunção aberta grava o fim 'voltou' e apaga o cookie", async () => {
    assuncaoIdMock.mockResolvedValue(ASSUNCAO_ANTIGA);
    expect((await returnToOwnTenantAction()).ok).toBe(true);
    expect(rpcMock).toHaveBeenCalledWith("platform_assuncao_encerrar", { p_id: ASSUNCAO_ANTIGA, p_tipo: "voltou" });
    expect(clearClienteMock).toHaveBeenCalledOnce();
  });

  it("rejeita sem usuário autenticado", async () => {
    getUserMock.mockResolvedValue({ data: { user: null } });
    const result = await returnToOwnTenantAction();
    expect(result.ok).toBe(false);
    expect(result.error).toMatch(/autenticado/);
    expect(clearClienteMock).not.toHaveBeenCalled();
  });
});

describe("trocarClienteAction", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getUserMock.mockResolvedValue({ data: { user: { id: USER_ID } } });
    rpcMock.mockResolvedValue({ data: ASSUNCAO_NOVA, error: null });
    assuncaoIdMock.mockResolvedValue(null);
    ctxMock.mockResolvedValue({ isPlatformAdmin: true, origem: { id: ORIGEM_ID, nome: "VDC" } });
  });

  it("assume outro cliente (cookie) e limpa a obra ativa", async () => {
    expect(await trocarClienteAction(TENANT_ID, MOTIVO)).toEqual({ ok: true });
    expect(rpcMock).toHaveBeenCalledWith("platform_assumir_tenant", expect.objectContaining({ p_tenant_id: TENANT_ID }));
    expect(setClienteMock).toHaveBeenCalledWith(TENANT_ID, ASSUNCAO_NOVA);
    expect(clearObraMock).toHaveBeenCalledOnce();
  });

  it("escolher a origem volta para casa: apaga o cookie e limpa a obra", async () => {
    expect(await trocarClienteAction(ORIGEM_ID)).toEqual({ ok: true });
    expect(clearClienteMock).toHaveBeenCalledOnce();
    expect(setClienteMock).not.toHaveBeenCalled();
    expect(rpcMock).not.toHaveBeenCalled();
    expect(clearObraMock).toHaveBeenCalledOnce();
  });

  it("não grava cookie nem limpa a obra quando a validação falha", async () => {
    rpcMock.mockResolvedValue({ data: null, error: { code: "42501" } });
    const r = await trocarClienteAction(TENANT_ID, MOTIVO);
    expect(r.ok).toBe(false);
    expect(setClienteMock).not.toHaveBeenCalled();
    expect(clearObraMock).not.toHaveBeenCalled();
  });

  it("T-262: assumir outro cliente sem motivo é recusado", async () => {
    const r = await trocarClienteAction(TENANT_ID);
    expect(r.ok).toBe(false);
    expect(rpcMock).not.toHaveBeenCalled();
    expect(clearObraMock).not.toHaveBeenCalled();
  });

  it("rejeita id inválido sem chamar o banco", async () => {
    expect((await trocarClienteAction("x", MOTIVO)).ok).toBe(false);
    expect(rpcMock).not.toHaveBeenCalled();
  });
});
