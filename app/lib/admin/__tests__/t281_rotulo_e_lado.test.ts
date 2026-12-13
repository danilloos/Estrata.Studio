import { describe, it, expect, vi, beforeEach } from "vitest";
import { salvarRotuloLoteAction } from "../lote/actions";
import { salvarObraAction } from "../obra/actions";
import { obraFormSchema } from "../schema";

const getUserMock = vi.fn();
const rpcMock = vi.fn();
const isAdminMock = vi.fn();
const projetoMock = vi.fn();
const obraMock = vi.fn();
const updateMock = vi.fn();
const updateEqMock = vi.fn();

vi.mock("@/lib/supabase-server", () => ({
  createServerClient: () =>
    Promise.resolve({
      auth: { getUser: getUserMock },
      rpc: rpcMock,
      from: (table: string) => {
        if (table === "app_user") {
          return { select: () => ({ eq: () => ({ maybeSingle: () => isAdminMock() }) }) };
        }
        if (table === "tenant") {
          return { select: () => ({ maybeSingle: () => Promise.resolve({ data: { id: TENANT_ID } }) }) };
        }
        if (table === "projeto") {
          return { select: () => ({ eq: () => ({ maybeSingle: () => projetoMock() }) }) };
        }
        if (table === "obra") {
          return { select: () => ({ eq: () => ({ maybeSingle: () => obraMock() }) }) };
        }
        throw new Error(`tabela inesperada: ${table}`);
      },
    }),
}));

vi.mock("@/lib/supabase-admin", () => ({
  createAdminClient: () => ({
    rpc: vi.fn().mockResolvedValue({ data: null, error: null }),
    from: () => ({
      update: (patch: unknown) => {
        updateMock(patch);
        return { eq: updateEqMock };
      },
    }),
  }),
}));
vi.mock("@/lib/logger", () => ({ logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() } }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

const TENANT_ID = "11111111-1111-1111-1111-111111111111";
const USER_ID = "22222222-2222-2222-2222-222222222222";
const PROJETO_ID = "33333333-3333-3333-3333-333333333333";
const OBRA_ID = "44444444-4444-4444-4444-444444444444";

beforeEach(() => {
  vi.clearAllMocks();
  getUserMock.mockResolvedValue({ data: { user: { id: USER_ID } } });
  rpcMock.mockResolvedValue({ data: false, error: null });
  isAdminMock.mockResolvedValue({ data: { is_tenant_admin: true } });
  projetoMock.mockResolvedValue({ data: { id: PROJETO_ID } });
  obraMock.mockResolvedValue({ data: { id: OBRA_ID, nome: "Obra", nome_base: "Obra" } });
  updateEqMock.mockResolvedValue({ error: null });
});

describe("salvarRotuloLoteAction", () => {
  it("quem não é admin é recusado", async () => {
    isAdminMock.mockResolvedValue({ data: { is_tenant_admin: false } });
    expect((await salvarRotuloLoteAction(PROJETO_ID, "Zona")).ok).toBe(false);
    expect(updateMock).not.toHaveBeenCalled();
  });

  it("palavra curta demais vira erro de campo", async () => {
    const r = await salvarRotuloLoteAction(PROJETO_ID, "Z");
    expect(r.ok).toBe(false);
    expect(r.fieldErrors?.rotulo_lote).toBeDefined();
    expect(updateMock).not.toHaveBeenCalled();
  });

  it("concessão fora do cliente é recusada", async () => {
    projetoMock.mockResolvedValue({ data: null });
    expect((await salvarRotuloLoteAction(PROJETO_ID, "Zona")).ok).toBe(false);
    expect(updateMock).not.toHaveBeenCalled();
  });

  it("grava a palavra aparada na concessão", async () => {
    const r = await salvarRotuloLoteAction(PROJETO_ID, "  Zona ");
    expect(updateMock).toHaveBeenCalledWith({ rotulo_lote: "Zona" });
    expect(updateEqMock).toHaveBeenCalledWith("id", PROJETO_ID);
    expect(r).toEqual({ ok: true });
  });

  it("recusa do CHECK do banco vira frase", async () => {
    updateEqMock.mockResolvedValue({ error: { code: "23514" } });
    const r = await salvarRotuloLoteAction(PROJETO_ID, "Zona");
    expect(r.ok).toBe(false);
    expect(r.error).toMatch(/2 a 30 caracteres/);
  });
});

describe("obra: lado da pista nova", () => {
  const base = { nome: "Obra Y", codigo: "", projeto_id: PROJETO_ID, status: "ativo" };

  it("o schema aceita direito/esquerdo e trata vazio como não informado", () => {
    expect(obraFormSchema.parse({ ...base, lado_pista_nova: "direito" })).toMatchObject({ lado_pista_nova: "direito" });
    expect(obraFormSchema.parse({ ...base, lado_pista_nova: "" })).toMatchObject({ lado_pista_nova: null });
    expect(obraFormSchema.safeParse({ ...base, lado_pista_nova: "norte" }).success).toBe(false);
  });

  it("salvarObraAction grava o lado informado", async () => {
    const r = await salvarObraAction(OBRA_ID, { ...base, lado_pista_nova: "esquerdo" });
    expect(r.ok).toBe(true);
    expect(updateMock).toHaveBeenCalledWith(expect.objectContaining({ lado_pista_nova: "esquerdo" }));
  });

  it("vazio grava nulo (lado não informado)", async () => {
    await salvarObraAction(OBRA_ID, { ...base, lado_pista_nova: "" });
    expect(updateMock).toHaveBeenCalledWith(expect.objectContaining({ lado_pista_nova: null }));
  });

  it("sem o campo no envio, o lado da obra não é tocado", async () => {
    await salvarObraAction(OBRA_ID, base);
    expect(updateMock.mock.calls[0][0]).not.toHaveProperty("lado_pista_nova");
  });
});
