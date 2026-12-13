import { describe, it, expect, vi, beforeEach } from "vitest";
import {
  salvarLiganteAction,
  excluirLiganteAction,
  salvarMaterialPetreoAction,
  excluirMaterialPetreoAction,
} from "../actions";

const getAdminContextMock = vi.fn();
vi.mock("@/lib/admin/queries", () => ({
  getAdminContext: () => getAdminContextMock(),
}));

const insertMock = vi.fn();
const updateEqMock = vi.fn();
const deleteEqMock = vi.fn();
vi.mock("@/lib/supabase-admin", () => ({
  createAdminClient: () => ({
    from: () => ({
      insert: insertMock,
      update: () => ({ eq: updateEqMock }),
      delete: () => ({ eq: deleteEqMock }),
    }),
  }),
}));

vi.mock("@/lib/logger", () => ({
  logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() },
}));

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

describe("insumo actions — guard platform_admin", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    insertMock.mockResolvedValue({ error: null });
    updateEqMock.mockResolvedValue({ error: null });
    deleteEqMock.mockResolvedValue({ error: null });
  });

  it("salvarLiganteAction nega quem não é platform_admin", async () => {
    getAdminContextMock.mockResolvedValue({ isPlatformAdmin: false });
    const result = await salvarLiganteAction({
      codigo: "CAP-50-70",
      nome: "CAP 50/70",
      categoria: "cap_convencional",
      ativo: true,
    });
    expect(result.ok).toBe(false);
    expect(insertMock).not.toHaveBeenCalled();
  });

  it("salvarLiganteAction nega sem sessão (ctx null)", async () => {
    getAdminContextMock.mockResolvedValue(null);
    const result = await salvarLiganteAction({
      codigo: "CAP-50-70",
      nome: "CAP 50/70",
      categoria: "cap_convencional",
      ativo: true,
    });
    expect(result.ok).toBe(false);
  });

  it("salvarLiganteAction cria (insert) quando platform_admin e sem id", async () => {
    getAdminContextMock.mockResolvedValue({ isPlatformAdmin: true });
    const result = await salvarLiganteAction({
      codigo: "CAP-50-70",
      nome: "CAP 50/70",
      categoria: "cap_convencional",
      ativo: true,
    });
    expect(result.ok).toBe(true);
    expect(insertMock).toHaveBeenCalledTimes(1);
    expect(updateEqMock).not.toHaveBeenCalled();
  });

  it("salvarLiganteAction atualiza (update) quando id presente", async () => {
    getAdminContextMock.mockResolvedValue({ isPlatformAdmin: true });
    const result = await salvarLiganteAction({
      id: "11111111-1111-1111-1111-111111111111",
      codigo: "CAP-50-70",
      nome: "CAP 50/70",
      categoria: "cap_convencional",
      ativo: true,
    });
    expect(result.ok).toBe(true);
    expect(updateEqMock).toHaveBeenCalledTimes(1);
    expect(insertMock).not.toHaveBeenCalled();
  });

  it("salvarLiganteAction rejeita dados inválidos antes de tocar o DB", async () => {
    getAdminContextMock.mockResolvedValue({ isPlatformAdmin: true });
    const result = await salvarLiganteAction({ codigo: "", nome: "", categoria: "invalida" });
    expect(result.ok).toBe(false);
    expect(insertMock).not.toHaveBeenCalled();
  });

  it("salvarLiganteAction traduz violação de unicidade de código", async () => {
    getAdminContextMock.mockResolvedValue({ isPlatformAdmin: true });
    insertMock.mockResolvedValue({ error: { code: "23505" } });
    const result = await salvarLiganteAction({
      codigo: "CAP-50-70",
      nome: "CAP 50/70",
      categoria: "cap_convencional",
      ativo: true,
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.fieldErrors?.codigo).toMatch(/já em uso/);
  });

  it("excluirLiganteAction nega quem não é platform_admin", async () => {
    getAdminContextMock.mockResolvedValue({ isPlatformAdmin: false });
    const result = await excluirLiganteAction("11111111-1111-1111-1111-111111111111");
    expect(result.ok).toBe(false);
    expect(deleteEqMock).not.toHaveBeenCalled();
  });

  it("excluirLiganteAction traduz violação de FK (insumo em uso)", async () => {
    getAdminContextMock.mockResolvedValue({ isPlatformAdmin: true });
    deleteEqMock.mockResolvedValue({ error: { code: "23503" } });
    const result = await excluirLiganteAction("11111111-1111-1111-1111-111111111111");
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toMatch(/em uso/);
  });

  it("salvarMaterialPetreoAction cria quando platform_admin", async () => {
    getAdminContextMock.mockResolvedValue({ isPlatformAdmin: true });
    const result = await salvarMaterialPetreoAction({
      codigo: "PETREO-BRITA0",
      nome: "Brita 0",
      categoria: "petreo",
      ativo: true,
    });
    expect(result.ok).toBe(true);
    expect(insertMock).toHaveBeenCalledTimes(1);
  });

  it("excluirMaterialPetreoAction nega quem não é platform_admin", async () => {
    getAdminContextMock.mockResolvedValue({ isPlatformAdmin: false });
    const result = await excluirMaterialPetreoAction("11111111-1111-1111-1111-111111111111");
    expect(result.ok).toBe(false);
    expect(deleteEqMock).not.toHaveBeenCalled();
  });
});
