import { describe, it, expect, vi, beforeEach } from "vitest";
import { criarSegmentoAction } from "../obra/actions";

const getUserMock = vi.fn();
const rpcMock = vi.fn();
const obraSelectMock = vi.fn();
const insertMock = vi.fn();

vi.mock("@/lib/supabase-server", () => ({
  createServerClient: () =>
    Promise.resolve({
      auth: { getUser: getUserMock },
      rpc: rpcMock,
      from: (table: string) => {
        if (table === "app_user") {
          return { select: () => ({ eq: () => ({ maybeSingle: () => Promise.resolve({ data: { is_tenant_admin: true } }) }) }) };
        }
        if (table === "tenant") {
          return { select: () => ({ maybeSingle: () => Promise.resolve({ data: { id: TENANT_ID } }) }) };
        }
        if (table === "obra") {
          return { select: () => ({ eq: () => ({ maybeSingle: () => obraSelectMock() }) }) };
        }
        throw new Error(`tabela inesperada: ${table}`);
      },
    }),
}));

vi.mock("@/lib/supabase-admin", () => ({
  createAdminClient: () => ({
    from: () => ({ insert: insertMock }),
  }),
}));

vi.mock("@/lib/logger", () => ({
  logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() },
}));

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

const TENANT_ID = "11111111-1111-1111-1111-111111111111";
const USER_ID = "22222222-2222-2222-2222-222222222222";
const OBRA_ID = "44444444-4444-4444-4444-444444444444";
const TRECHO_ID = "55555555-5555-5555-5555-555555555555";

const VALID_INPUT = {
  trecho_id: TRECHO_ID,
  ordem: 1,
  km_ref_inicial: "408+500",
  km_ref_final: "409+000",
  tipo_pista: "dupla",
  previsao_duplicacao: false,
  marginal_sul_existe: false,
  marginal_norte_existe: false,
  previsao_marginal_sul: false,
  previsao_marginal_norte: false,
};

describe("criarSegmentoAction", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getUserMock.mockResolvedValue({ data: { user: { id: USER_ID } } });
    rpcMock.mockResolvedValue({ data: false, error: null });
    obraSelectMock.mockResolvedValue({ data: { id: OBRA_ID } });
    insertMock.mockResolvedValue({ error: null });
  });

  it("rejeita sem usuário autenticado", async () => {
    getUserMock.mockResolvedValue({ data: { user: null } });
    const result = await criarSegmentoAction(OBRA_ID, VALID_INPUT);
    expect(result.ok).toBe(false);
    expect(insertMock).not.toHaveBeenCalled();
  });

  it("rejeita dados inválidos (tipo_pista fora do enum)", async () => {
    const result = await criarSegmentoAction(OBRA_ID, { ...VALID_INPUT, tipo_pista: "tripla" });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.fieldErrors?.tipo_pista).toBeDefined();
    expect(insertMock).not.toHaveBeenCalled();
  });

  it("rejeita quando a obra não pertence ao tenant efetivo", async () => {
    obraSelectMock.mockResolvedValue({ data: null });
    const result = await criarSegmentoAction(OBRA_ID, VALID_INPUT);
    expect(result.ok).toBe(false);
    expect(insertMock).not.toHaveBeenCalled();
  });

  it("cria o segmento com os campos validados", async () => {
    const result = await criarSegmentoAction(OBRA_ID, VALID_INPUT);
    expect(result.ok).toBe(true);
    expect(insertMock).toHaveBeenCalledWith({
      tenant_id: TENANT_ID,
      obra_id: OBRA_ID,
      trecho_id: TRECHO_ID,
      ordem: 1,
      km_ref_inicial: "408+500",
      km_ref_final: "409+000",
      tipo_pista: "dupla",
      previsao_duplicacao: false,
      marginal_sul_existe: false,
      marginal_norte_existe: false,
      previsao_marginal_sul: false,
      previsao_marginal_norte: false,
      criado_por: USER_ID,
    });
  });

  it("propaga booleanos true (previsão de duplicação + marginais)", async () => {
    const result = await criarSegmentoAction(OBRA_ID, {
      ...VALID_INPUT,
      previsao_duplicacao: true,
      marginal_sul_existe: true,
      previsao_marginal_norte: true,
    });
    expect(result.ok).toBe(true);
    expect(insertMock).toHaveBeenCalledWith(
      expect.objectContaining({
        previsao_duplicacao: true,
        marginal_sul_existe: true,
        previsao_marginal_norte: true,
      })
    );
  });

  it("retorna erro genérico quando o insert falha", async () => {
    insertMock.mockResolvedValue({ error: { message: "db down" } });
    const result = await criarSegmentoAction(OBRA_ID, VALID_INPUT);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toMatch(/Falha ao cadastrar/);
  });
});
