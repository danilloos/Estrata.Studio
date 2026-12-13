import { describe, it, expect, vi, beforeEach } from "vitest";
import { obraFormSchema } from "../schema";
import { criarObraAction, salvarObraAction } from "../obra/actions";

const getUserMock = vi.fn();
const rpcMock = vi.fn();
const projetoSelectMock = vi.fn();
const obraSelectMock = vi.fn();
const loteSelectMock = vi.fn();
const insertMock = vi.fn();
const updateEqMock = vi.fn();
const updatePayloadMock = vi.fn();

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
        if (table === "obra") {
          return { select: () => ({ eq: () => ({ maybeSingle: () => obraSelectMock() }) }) };
        }
        if (table === "lote_concessao") {
          return { select: () => ({ eq: () => ({ maybeSingle: () => loteSelectMock() }) }) };
        }
        throw new Error(`tabela inesperada: ${table}`);
      },
    }),
}));

vi.mock("@/lib/supabase-admin", () => ({
  createAdminClient: () => ({
    // T-210: salvar com nome novo recalcula o título pela malha.
    rpc: () => Promise.resolve({ data: null, error: null }),
    from: () => ({
      insert: insertMock,
      update: (payload: unknown) => {
        updatePayloadMock(payload);
        return { eq: updateEqMock };
      },
    }),
  }),
}));

vi.mock("@/lib/logger", () => ({
  logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() },
}));

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

const TENANT_ID = "11111111-1111-1111-1111-111111111111";
const USER_ID = "22222222-2222-2222-2222-222222222222";
const PROJETO_ID = "33333333-3333-3333-3333-333333333333";
const OUTRO_PROJETO_ID = "55555555-5555-5555-5555-555555555555";
const OBRA_ID = "44444444-4444-4444-4444-444444444444";
const LOTE_ID = "66666666-6666-6666-6666-666666666666";

const base = { nome: "Duplicação km 100", codigo: "", projeto_id: PROJETO_ID, status: "ativo" };

describe("T-166 obraFormSchema — lote", () => {
  it("aceita obra sem lote (vínculo opcional) e normaliza para null", () => {
    const r = obraFormSchema.safeParse(base);
    expect(r.success && r.data.lote_concessao_id).toBeNull();
  });

  it("trata lote vazio do select como null", () => {
    const r = obraFormSchema.safeParse({ ...base, lote_concessao_id: "" });
    expect(r.success && r.data.lote_concessao_id).toBeNull();
  });

  it("aceita lote uuid", () => {
    const r = obraFormSchema.safeParse({ ...base, lote_concessao_id: LOTE_ID });
    expect(r.success && r.data.lote_concessao_id).toBe(LOTE_ID);
  });

  it("rejeita lote que não é uuid", () => {
    expect(obraFormSchema.safeParse({ ...base, lote_concessao_id: "abc" }).success).toBe(false);
  });
});

describe("T-166 criarObraAction — vínculo com lote", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getUserMock.mockResolvedValue({ data: { user: { id: USER_ID } } });
    rpcMock.mockResolvedValue({ data: false, error: null });
    projetoSelectMock.mockResolvedValue({ data: { id: PROJETO_ID } });
    loteSelectMock.mockResolvedValue({ data: { id: LOTE_ID, projeto_id: PROJETO_ID } });
    insertMock.mockResolvedValue({ error: null });
  });

  it("grava a obra no lote quando lote e obra são da mesma concessão", async () => {
    const r = await criarObraAction({ ...base, lote_concessao_id: LOTE_ID });
    expect(r.ok).toBe(true);
    expect(insertMock).toHaveBeenCalledWith(expect.objectContaining({ lote_concessao_id: LOTE_ID }));
  });

  it("sem lote, grava lote_concessao_id nulo e nem consulta lote", async () => {
    const r = await criarObraAction(base);
    expect(r.ok).toBe(true);
    expect(insertMock).toHaveBeenCalledWith(expect.objectContaining({ lote_concessao_id: null }));
    expect(loteSelectMock).not.toHaveBeenCalled();
  });

  it("nega lote que o autor não enxerga (outro tenant), sem inserir", async () => {
    loteSelectMock.mockResolvedValue({ data: null });
    const r = await criarObraAction({ ...base, lote_concessao_id: LOTE_ID });
    expect(r.ok).toBe(false);
    expect(insertMock).not.toHaveBeenCalled();
  });

  it("recusa lote de outra concessão com erro de campo legível, sem inserir", async () => {
    loteSelectMock.mockResolvedValue({ data: { id: LOTE_ID, projeto_id: OUTRO_PROJETO_ID } });
    const r = await criarObraAction({ ...base, lote_concessao_id: LOTE_ID });
    expect(r.ok).toBe(false);
    expect(r.fieldErrors?.lote_concessao_id).toMatch(/concessão/);
    expect(insertMock).not.toHaveBeenCalled();
  });

  it("se o banco ainda assim barrar pela FK (23503), devolve erro legível", async () => {
    // Rede de segurança da mig 0081: a action valida, mas a FK composta é
    // quem garante — inclusive contra corrida entre a checagem e a escrita.
    insertMock.mockResolvedValue({ error: { code: "23503" } });
    const r = await criarObraAction({ ...base, lote_concessao_id: LOTE_ID });
    expect(r.ok).toBe(false);
    expect(r.fieldErrors?.lote_concessao_id).toBeDefined();
  });
});

describe("T-166 salvarObraAction — vínculo com lote", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getUserMock.mockResolvedValue({ data: { user: { id: USER_ID } } });
    rpcMock.mockResolvedValue({ data: false, error: null });
    projetoSelectMock.mockResolvedValue({ data: { id: PROJETO_ID } });
    obraSelectMock.mockResolvedValue({ data: { id: OBRA_ID } });
    loteSelectMock.mockResolvedValue({ data: { id: LOTE_ID, projeto_id: PROJETO_ID } });
    updateEqMock.mockResolvedValue({ error: null });
  });

  it("vincula a obra ao lote na edição", async () => {
    const r = await salvarObraAction(OBRA_ID, { ...base, lote_concessao_id: LOTE_ID });
    expect(r.ok).toBe(true);
    expect(updatePayloadMock).toHaveBeenCalledWith(expect.objectContaining({ lote_concessao_id: LOTE_ID }));
  });

  it("desvincula quando o lote volta a vazio", async () => {
    const r = await salvarObraAction(OBRA_ID, { ...base, lote_concessao_id: "" });
    expect(r.ok).toBe(true);
    expect(updatePayloadMock).toHaveBeenCalledWith(expect.objectContaining({ lote_concessao_id: null }));
  });

  it("recusa trocar a concessão mantendo um lote da concessão antiga", async () => {
    loteSelectMock.mockResolvedValue({ data: { id: LOTE_ID, projeto_id: OUTRO_PROJETO_ID } });
    const r = await salvarObraAction(OBRA_ID, { ...base, lote_concessao_id: LOTE_ID });
    expect(r.ok).toBe(false);
    expect(r.fieldErrors?.lote_concessao_id).toBeDefined();
    expect(updatePayloadMock).not.toHaveBeenCalled();
  });
});
