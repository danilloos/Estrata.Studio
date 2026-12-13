import { describe, it, expect, vi, beforeEach } from "vitest";
import { loteConcessaoFormSchema } from "../schema";
import { criarLoteConcessaoAction } from "../lote/actions";

const getUserMock = vi.fn();
const rpcMock = vi.fn();
const projetoSelectMock = vi.fn();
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
        if (table === "projeto") {
          return { select: () => ({ eq: () => ({ maybeSingle: () => projetoSelectMock() }) }) };
        }
        throw new Error(`tabela inesperada: ${table}`);
      },
    }),
}));

vi.mock("@/lib/supabase-admin", () => ({
  createAdminClient: () => ({ from: () => ({ insert: insertMock }) }),
}));

vi.mock("@/lib/logger", () => ({
  logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() },
}));

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

const TENANT_ID = "11111111-1111-1111-1111-111111111111";
const USER_ID = "22222222-2222-2222-2222-222222222222";
const PROJETO_ID = "33333333-3333-3333-3333-333333333333";

const valido = { projeto_id: PROJETO_ID, codigo: "L001", descricao: "Lote 1 — BR-116/BA norte" };

describe("T-166 loteConcessaoFormSchema", () => {
  it("aceita código de 4 alfanuméricos e descrição preenchida", () => {
    expect(loteConcessaoFormSchema.safeParse(valido).success).toBe(true);
  });

  it.each([
    ["curto", "L01"],
    ["longo", "L0001"],
    ["com símbolo", "L-01"],
    ["com espaço interno", "L 01"],
  ])("rejeita código %s (%s)", (_, codigo) => {
    expect(loteConcessaoFormSchema.safeParse({ ...valido, codigo }).success).toBe(false);
  });

  it("normaliza o código para maiúsculas", () => {
    // O UNIQUE do banco diferencia caixa: sem normalizar, "l001" e "L001"
    // conviveriam como lotes distintos na mesma concessão.
    const r = loteConcessaoFormSchema.safeParse({ ...valido, codigo: "l0a1" });
    expect(r.success && r.data.codigo).toBe("L0A1");
  });

  it("ignora espaços nas pontas do código", () => {
    const r = loteConcessaoFormSchema.safeParse({ ...valido, codigo: "  L001 " });
    expect(r.success && r.data.codigo).toBe("L001");
  });

  it("rejeita descrição vazia ou só com espaços", () => {
    expect(loteConcessaoFormSchema.safeParse({ ...valido, descricao: "   " }).success).toBe(false);
  });

  it("exige concessão válida", () => {
    expect(loteConcessaoFormSchema.safeParse({ ...valido, projeto_id: "x" }).success).toBe(false);
  });
});

describe("T-166 criarLoteConcessaoAction", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getUserMock.mockResolvedValue({ data: { user: { id: USER_ID } } });
    rpcMock.mockResolvedValue({ data: false, error: null });
    projetoSelectMock.mockResolvedValue({ data: { id: PROJETO_ID } });
    insertMock.mockResolvedValue({ error: null });
  });

  it("cria o lote no tenant efetivo com o código normalizado", async () => {
    const r = await criarLoteConcessaoAction({ ...valido, codigo: "l001" });
    expect(r.ok).toBe(true);
    expect(insertMock).toHaveBeenCalledWith(
      expect.objectContaining({
        tenant_id: TENANT_ID,
        projeto_id: PROJETO_ID,
        codigo: "L001",
        descricao: valido.descricao,
        criado_por: USER_ID,
      })
    );
  });

  it("rejeita sem usuário autenticado, sem tocar no banco", async () => {
    getUserMock.mockResolvedValue({ data: { user: null } });
    const r = await criarLoteConcessaoAction(valido);
    expect(r.ok).toBe(false);
    expect(insertMock).not.toHaveBeenCalled();
  });

  it("nega concessão que o autor não enxerga (outro tenant), sem inserir", async () => {
    // A escrita usa service_role, que ignora a RLS: é esta leitura com o
    // client normal que impede um admin do tenant A de criar lote numa
    // concessão do tenant B forjando o projeto_id no POST.
    projetoSelectMock.mockResolvedValue({ data: null });
    const r = await criarLoteConcessaoAction(valido);
    expect(r.ok).toBe(false);
    expect(insertMock).not.toHaveBeenCalled();
  });

  it("devolve erro de campo em código inválido, sem inserir", async () => {
    const r = await criarLoteConcessaoAction({ ...valido, codigo: "L1" });
    expect(r.ok).toBe(false);
    expect(r.fieldErrors?.codigo).toBeDefined();
    expect(insertMock).not.toHaveBeenCalled();
  });

  it("traduz código duplicado (23505) em erro de campo legível", async () => {
    insertMock.mockResolvedValue({ error: { code: "23505" } });
    const r = await criarLoteConcessaoAction(valido);
    expect(r.ok).toBe(false);
    expect(r.fieldErrors?.codigo).toMatch(/uso/);
  });
});
