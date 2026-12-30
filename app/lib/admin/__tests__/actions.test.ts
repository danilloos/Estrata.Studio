import { describe, it, expect, vi, beforeEach } from "vitest";
import { criarProjetoAction } from "../obra/actions";

// --- Mocks ------------------------------------------------------------

const getUserMock = vi.fn();
const rpcMock = vi.fn();
const insertMock = vi.fn();
const adminTablesMock = vi.fn();
const nomesExistentesMock = vi.fn<() => { nome: string }[]>(() => []);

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
        throw new Error(`tabela inesperada: ${table}`);
      },
    }),
}));

vi.mock("@/lib/supabase-admin", () => ({
  createAdminClient: () => ({
    from: (table: string) => {
      adminTablesMock(table);
      return {
        insert: insertMock,
        select: () => ({ eq: () => ({ is: () => Promise.resolve({ data: nomesExistentesMock(), error: null }) }) }),
      };
    },
  }),
}));

vi.mock("@/lib/logger", () => ({
  logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() },
}));

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

const TENANT_ID = "11111111-1111-1111-1111-111111111111";
const USER_ID = "22222222-2222-2222-2222-222222222222";

describe("criarProjetoAction", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getUserMock.mockResolvedValue({ data: { user: { id: USER_ID } } });
    rpcMock.mockResolvedValue({ data: false, error: null });
    insertMock.mockResolvedValue({ error: null });
    nomesExistentesMock.mockReturnValue([]);
  });

  it("rejeita sem usuário autenticado", async () => {
    getUserMock.mockResolvedValue({ data: { user: null } });
    const result = await criarProjetoAction({ nome: "Rodovia X", codigo: "", status: "ativo" });
    expect(result.ok).toBe(false);
    expect(insertMock).not.toHaveBeenCalled();
  });

  it("rejeita dados inválidos (nome curto)", async () => {
    const result = await criarProjetoAction({ nome: "A", codigo: "", status: "ativo" });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.fieldErrors?.nome).toBeDefined();
    expect(insertMock).not.toHaveBeenCalled();
  });

  it("cria o projeto no tenant efetivo do autor", async () => {
    const result = await criarProjetoAction({ nome: "Rodovia X", codigo: "RX-01", status: "ativo" });
    expect(result.ok).toBe(true);
    expect(insertMock).toHaveBeenCalledWith({
      tenant_id: TENANT_ID,
      nome: "Rodovia X",
      codigo: "RX-01",
      status: "ativo",
    });
  });

  it("D-B: criar projeto NÃO dá acesso automático a ninguém (sem projeto_membership)", async () => {
    await criarProjetoAction({ nome: "Rodovia Nova", codigo: "", status: "ativo" });
    expect(adminTablesMock.mock.calls.map(([t]) => t)).toEqual(["projeto"]);
  });

  it("traduz violação de unicidade de código em erro de campo", async () => {
    insertMock.mockResolvedValue({ error: { code: "23505" } });
    const result = await criarProjetoAction({ nome: "Rodovia X", codigo: "RX-01", status: "ativo" });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.fieldErrors?.codigo).toMatch(/já em uso/);
    }
  });

  it("nome repetido no cliente (sem diferença de caixa ou espaços) vira erro no campo nome", async () => {
    insertMock.mockResolvedValue({ error: { code: "23505" } });
    nomesExistentesMock.mockReturnValue([{ nome: "Rodovias Modelo" }]);
    const result = await criarProjetoAction({ nome: "  rodovias modelo ", codigo: "RM-02", status: "ativo" });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.fieldErrors?.nome).toBe("Já existe um projeto com este nome neste cliente. Escolha outro nome.");
      expect(result.fieldErrors?.codigo).toBeUndefined();
    }
  });

  it("mensagem genérica em outros erros do banco", async () => {
    insertMock.mockResolvedValue({ error: { code: "XX000" } });
    const result = await criarProjetoAction({ nome: "Rodovia X", codigo: "", status: "ativo" });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toMatch(/Tente novamente/);
  });
});
