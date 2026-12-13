import { describe, it, expect, vi, beforeEach } from "vitest";
import { faixaLoteFormSchema } from "../schema";
import { adicionarFaixaLoteAction, removerFaixaLoteAction } from "../lote/faixa_actions";

const getUserMock = vi.fn();
const isAdminMock = vi.fn();
const loteSelectMock = vi.fn();
const faixaSelectMock = vi.fn();
const rodoviaNaMalhaMock = vi.fn();
const insertMock = vi.fn();
const deleteEqMock = vi.fn();

vi.mock("@/lib/supabase-server", () => ({
  createServerClient: () =>
    Promise.resolve({
      auth: { getUser: getUserMock },
      rpc: () => Promise.resolve({ data: false, error: null }),
      from: (table: string) => {
        if (table === "app_user") {
          return { select: () => ({ eq: () => ({ maybeSingle: () => isAdminMock() }) }) };
        }
        if (table === "tenant") {
          return { select: () => ({ maybeSingle: () => Promise.resolve({ data: { id: TENANT_ID } }) }) };
        }
        if (table === "lote_concessao") {
          return { select: () => ({ eq: () => ({ maybeSingle: () => loteSelectMock() }) }) };
        }
        if (table === "lote_faixa") {
          return { select: () => ({ eq: () => ({ maybeSingle: () => faixaSelectMock() }) }) };
        }
        if (table === "malha_marco") {
          // .select().eq(projeto).eq(coluna, rodovia).limit(1)
          return {
            select: () => ({
              eq: () => ({ eq: (coluna: string) => ({ limit: () => rodoviaNaMalhaMock(coluna) }) }),
            }),
          };
        }
        throw new Error(`tabela inesperada: ${table}`);
      },
    }),
}));

vi.mock("@/lib/supabase-admin", () => ({
  createAdminClient: () => ({
    from: () => ({ insert: insertMock, delete: () => ({ eq: deleteEqMock }) }),
  }),
}));

vi.mock("@/lib/logger", () => ({ logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() } }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

const TENANT_ID = "11111111-1111-1111-1111-111111111111";
const USER_ID = "22222222-2222-2222-2222-222222222222";
const PROJETO_ID = "33333333-3333-3333-3333-333333333333";
const LOTE_ID = "44444444-4444-4444-4444-444444444444";
const FAIXA_ID = "55555555-5555-5555-5555-555555555555";

const valido = { lote_concessao_id: LOTE_ID, rodovia: "BR-116/BA", km_inicial: "0+000", km_final: "120+000" };

describe("T-169 f5 faixaLoteFormSchema", () => {
  it("aceita estaca e número com vírgula", () => {
    const r = faixaLoteFormSchema.safeParse({ ...valido, km_final: "120,5" });
    expect(r.success && [r.data.km_inicial, r.data.km_final]).toEqual([0, 120.5]);
  });

  it("km final precisa ser maior que o inicial", () => {
    const r = faixaLoteFormSchema.safeParse({ ...valido, km_final: "0+000" });
    expect(r.success).toBe(false);
    if (!r.success) expect(r.error.issues[0].path).toEqual(["km_final"]);
  });

  it("km ilegível tem mensagem com o formato esperado", () => {
    const r = faixaLoteFormSchema.safeParse({ ...valido, km_inicial: "km zero" });
    expect(!r.success && r.error.issues[0].message).toMatch(/120\+000/);
  });
});

describe("T-169 f5 adicionarFaixaLoteAction", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getUserMock.mockResolvedValue({ data: { user: { id: USER_ID } } });
    isAdminMock.mockResolvedValue({ data: { is_tenant_admin: true } });
    loteSelectMock.mockResolvedValue({ data: { id: LOTE_ID, projeto_id: PROJETO_ID } });
    rodoviaNaMalhaMock.mockResolvedValue({ data: [{ id: "m1" }], error: null });
    insertMock.mockResolvedValue({ error: null });
  });

  it("grava a faixa com tenant do contexto e concessão do LOTE (nunca do formulário)", async () => {
    const r = await adicionarFaixaLoteAction({ ...valido, projeto_id: "forjado" });
    expect(r).toEqual({ ok: true });
    expect(insertMock).toHaveBeenCalledWith({
      tenant_id: TENANT_ID,
      projeto_id: PROJETO_ID,
      lote_concessao_id: LOTE_ID,
      rodovia: "BR-116/BA",
      km_inicial: 0,
      km_final: 120,
      criado_por: USER_ID,
    });
  });

  it("não-admin é negado sem tocar no banco", async () => {
    isAdminMock.mockResolvedValue({ data: { is_tenant_admin: false } });
    expect((await adicionarFaixaLoteAction(valido)).ok).toBe(false);
    expect(insertMock).not.toHaveBeenCalled();
  });

  it("lote invisível pela RLS (outro tenant) é negado", async () => {
    loteSelectMock.mockResolvedValue({ data: null });
    expect((await adicionarFaixaLoteAction(valido)).ok).toBe(false);
    expect(insertMock).not.toHaveBeenCalled();
  });

  it("rodovia que não existe na malha da concessão é erro de campo", async () => {
    rodoviaNaMalhaMock.mockResolvedValue({ data: [], error: null });
    const r = await adicionarFaixaLoteAction({ ...valido, rodovia: "BR-999/XX" });
    expect(r).toMatchObject({ ok: false, fieldErrors: { rodovia: expect.stringMatching(/não existe na malha/) } });
    expect(insertMock).not.toHaveBeenCalled();
  });

  it("rodovia que só existe como endereço coincidente vale", async () => {
    rodoviaNaMalhaMock.mockImplementation(async (coluna: string) =>
      coluna === "rodovia_coincidente" ? { data: [{ id: "m9" }], error: null } : { data: [], error: null }
    );
    expect(await adicionarFaixaLoteAction({ ...valido, rodovia: "BR-324/BA" })).toEqual({ ok: true });
  });

  it("sobreposição recusada pelo banco (23P01) vira erro legível no km inicial", async () => {
    insertMock.mockResolvedValue({ error: { code: "23P01", message: "conflicting key value" } });
    const r = await adicionarFaixaLoteAction(valido);
    expect(r).toMatchObject({ ok: false, fieldErrors: { km_inicial: expect.stringMatching(/já pertence/) } });
  });
});

describe("T-169 f5 removerFaixaLoteAction", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getUserMock.mockResolvedValue({ data: { user: { id: USER_ID } } });
    isAdminMock.mockResolvedValue({ data: { is_tenant_admin: true } });
    faixaSelectMock.mockResolvedValue({ data: { id: FAIXA_ID } });
    deleteEqMock.mockResolvedValue({ error: null });
  });

  it("remove faixa visível", async () => {
    expect(await removerFaixaLoteAction(FAIXA_ID)).toEqual({ ok: true });
    expect(deleteEqMock).toHaveBeenCalledWith("id", FAIXA_ID);
  });

  it("faixa de outro tenant (invisível) não é removida", async () => {
    faixaSelectMock.mockResolvedValue({ data: null });
    expect((await removerFaixaLoteAction(FAIXA_ID)).ok).toBe(false);
    expect(deleteEqMock).not.toHaveBeenCalled();
  });

  it("id malformado é negado", async () => {
    expect((await removerFaixaLoteAction("x")).ok).toBe(false);
  });
});
