import { describe, it, expect, vi, beforeEach } from "vitest";
import { renomearProjetoAction } from "../obra/actions";

// Mocks no molde de actions.test.ts. A troca é gravada pelo client DO USUÁRIO (RLS; o gatilho de auditoria
// grava o autor); o client do dono não pode ser usado.

const TENANT_ID = "11111111-1111-1111-1111-111111111111";
const USER_ID = "22222222-2222-2222-2222-222222222222";
const PROJETO_ID = "33333333-3333-4333-8333-333333333333";

const getUserMock = vi.fn();
const rpcMock = vi.fn();
const projetoVisivelMock = vi.fn<() => { id: string; nome: string } | null>();
const updateMock = vi.fn();
const updateEqMock = vi.fn();
const adminUsadoMock = vi.fn();
let appUser: { is_tenant_admin: boolean } = { is_tenant_admin: true };
let updateResultado: () => { data: { id: string }[] | null; error: { code?: string } | null } = () => ({ data: [{ id: PROJETO_ID }], error: null });

vi.mock("@/lib/supabase-server", () => ({
  createServerClient: () =>
    Promise.resolve({
      auth: { getUser: getUserMock },
      rpc: rpcMock,
      from: (table: string) => {
        if (table === "app_user") return { select: () => ({ eq: () => ({ maybeSingle: () => Promise.resolve({ data: appUser }) }) }) };
        if (table === "tenant") return { select: () => ({ maybeSingle: () => Promise.resolve({ data: { id: TENANT_ID } }) }) };
        if (table === "projeto") {
          return {
            select: () => ({ eq: () => ({ maybeSingle: () => Promise.resolve({ data: projetoVisivelMock() }) }) }),
            update: (v: unknown) => {
              updateMock(v);
              return {
                eq: (...a: unknown[]) => {
                  updateEqMock(...a);
                  return { eq: (...b: unknown[]) => { updateEqMock(...b); return { select: () => Promise.resolve(updateResultado()) }; } };
                },
              };
            },
          };
        }
        throw new Error(`tabela inesperada: ${table}`);
      },
    }),
}));

vi.mock("@/lib/supabase-admin", () => ({
  createAdminClient: () => {
    adminUsadoMock();
    throw new Error("o client do dono não deve ser usado ao renomear");
  },
}));

vi.mock("@/lib/logger", () => ({ logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() } }));
const revalidarMock = vi.fn();
vi.mock("next/cache", () => ({ revalidatePath: (p: string) => revalidarMock(p) }));

const MSG_REPETIDO = "Já existe um projeto com este nome neste cliente. Escolha outro nome.";

describe("renomearProjetoAction", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    appUser = { is_tenant_admin: true };
    getUserMock.mockResolvedValue({ data: { user: { id: USER_ID } } });
    rpcMock.mockResolvedValue({ data: false, error: null });
    projetoVisivelMock.mockReturnValue({ id: PROJETO_ID, nome: "Rodovias Modelo" });
    updateResultado = () => ({ data: [{ id: PROJETO_ID }], error: null });
  });

  it("recusa quem não é administrador (nem do cliente nem da plataforma)", async () => {
    appUser = { is_tenant_admin: false };
    const r = await renomearProjetoAction(PROJETO_ID, { nome: "Rodovias Exemplo" });
    expect(r.ok).toBe(false);
    expect(updateMock).not.toHaveBeenCalled();
  });

  it("aceita o administrador da plataforma (a política projeto_update o admite no cliente assumido)", async () => {
    appUser = { is_tenant_admin: false };
    rpcMock.mockResolvedValue({ data: true, error: null });
    const r = await renomearProjetoAction(PROJETO_ID, { nome: "Rodovias Exemplo" });
    expect(r.ok).toBe(true);
    expect(updateMock).toHaveBeenCalledTimes(1);
    expect(adminUsadoMock).not.toHaveBeenCalled();
  });

  it("recusa sem usuário autenticado", async () => {
    getUserMock.mockResolvedValue({ data: { user: null } });
    const r = await renomearProjetoAction(PROJETO_ID, { nome: "Rodovias Exemplo" });
    expect(r.ok).toBe(false);
    expect(updateMock).not.toHaveBeenCalled();
  });

  it("valida o nome com o mesmo schema da criação (curto e acima de 120)", async () => {
    const curto = await renomearProjetoAction(PROJETO_ID, { nome: "A" });
    expect(curto.ok).toBe(false);
    if (!curto.ok) expect(curto.fieldErrors?.nome).toBeDefined();
    const longo = await renomearProjetoAction(PROJETO_ID, { nome: "x".repeat(121) });
    expect(longo.ok).toBe(false);
    if (!longo.ok) expect(longo.fieldErrors?.nome).toBe("Nome deve ter no máximo 120 caracteres.");
    expect(updateMock).not.toHaveBeenCalled();
  });

  it("grava só o nome pelo client do usuário (autor na auditoria), com id e cliente no filtro, e atualiza as telas", async () => {
    const r = await renomearProjetoAction(PROJETO_ID, { nome: "  Rodovias Exemplo " });
    expect(r.ok).toBe(true);
    expect(updateMock).toHaveBeenCalledWith({ nome: "Rodovias Exemplo" });
    expect(updateEqMock).toHaveBeenCalledWith("id", PROJETO_ID);
    expect(updateEqMock).toHaveBeenCalledWith("tenant_id", TENANT_ID);
    expect(adminUsadoMock).not.toHaveBeenCalled();
    expect(revalidarMock).toHaveBeenCalledWith("/admin/projetos");
  });

  it("nome igual ao atual: não grava e fecha sem erro", async () => {
    const r = await renomearProjetoAction(PROJETO_ID, { nome: " Rodovias Modelo " });
    expect(r).toEqual({ ok: true });
    expect(updateMock).not.toHaveBeenCalled();
  });

  it("mudar só a caixa das letras é correção válida e grava", async () => {
    const r = await renomearProjetoAction(PROJETO_ID, { nome: "RODOVIAS MODELO" });
    expect(r.ok).toBe(true);
    expect(updateMock).toHaveBeenCalledWith({ nome: "RODOVIAS MODELO" });
  });

  it("zero linhas mudadas (RLS não deixou) é recusado, sem cair no client do dono", async () => {
    updateResultado = () => ({ data: [], error: null });
    const r = await renomearProjetoAction(PROJETO_ID, { nome: "Rodovias Exemplo" });
    expect(r.ok).toBe(false);
    expect(adminUsadoMock).not.toHaveBeenCalled();
    expect(revalidarMock).not.toHaveBeenCalled();
  });

  it("zero linhas para o administrador da plataforma também é recusado (não há segundo caminho pelo dono)", async () => {
    appUser = { is_tenant_admin: false };
    rpcMock.mockResolvedValue({ data: true, error: null });
    updateResultado = () => ({ data: null, error: null });
    const r = await renomearProjetoAction(PROJETO_ID, { nome: "Rodovias Exemplo" });
    expect(r.ok).toBe(false);
    expect(adminUsadoMock).not.toHaveBeenCalled();
  });

  it("nome de outro projeto ativo do cliente (23505) vira erro no campo, com a frase da criação", async () => {
    updateResultado = () => ({ data: null, error: { code: "23505" } });
    const r = await renomearProjetoAction(PROJETO_ID, { nome: "  rodovias EXEMPLO " });
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.fieldErrors?.nome).toBe(MSG_REPETIDO);
      expect(r.error).toBe(MSG_REPETIDO);
    }
  });

  it("projeto de outro cliente (invisível pela RLS) é recusado sem gravar", async () => {
    projetoVisivelMock.mockReturnValue(null);
    const r = await renomearProjetoAction(PROJETO_ID, { nome: "Rodovias Exemplo" });
    expect(r.ok).toBe(false);
    expect(updateMock).not.toHaveBeenCalled();
  });

  it("outro erro do banco: mensagem genérica em português", async () => {
    updateResultado = () => ({ data: null, error: { code: "XX000" } });
    const r = await renomearProjetoAction(PROJETO_ID, { nome: "Rodovias Exemplo" });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toMatch(/Tente novamente/);
  });
});
