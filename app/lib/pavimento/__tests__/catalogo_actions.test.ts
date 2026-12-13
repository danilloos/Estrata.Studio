import { describe, it, expect, vi, beforeEach } from "vitest";
import { criarCamadaTipoAction, atualizarCamadaTipoAction } from "../catalogo_actions";

const createCamadaTipoMock = vi.fn();
const updateCamadaTipoMock = vi.fn();
vi.mock("../queries", () => ({
  createCamadaTipo: (...args: unknown[]) => createCamadaTipoMock(...args),
  updateCamadaTipo: (...args: unknown[]) => updateCamadaTipoMock(...args),
}));

vi.mock("@/lib/auth", () => ({ requireUser: () => Promise.resolve({ id: "u1" }) }));

const revalidatePathMock = vi.fn();
vi.mock("next/cache", () => ({
  revalidatePath: (path: string) => revalidatePathMock(path),
}));

const TIPO_ID = "11111111-1111-1111-1111-111111111111";

describe("criarCamadaTipoAction", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    createCamadaTipoMock.mockResolvedValue({ id: TIPO_ID });
  });

  it("rejeita grupo fora do catálogo fechado", async () => {
    const result = await criarCamadaTipoAction({ grupo: "drenagem", nome: "X", ordem: 0, ativo: true });
    expect(result.ok).toBe(false);
    expect(createCamadaTipoMock).not.toHaveBeenCalled();
  });

  it("rejeita nome vazio", async () => {
    const result = await criarCamadaTipoAction({
      grupo: "estrutura_pavimento",
      nome: "",
      ordem: 0,
      ativo: true,
    });
    expect(result.ok).toBe(false);
    expect(result.fieldErrors?.nome).toBeDefined();
  });

  it("cria com sucesso e revalida /admin/pavimento-camadas", async () => {
    const result = await criarCamadaTipoAction({
      grupo: "estrutura_pavimento",
      nome: "Sub-Base",
      ordem: 1,
      ativo: true,
    });
    expect(result).toEqual({ ok: true, id: TIPO_ID });
    expect(revalidatePathMock).toHaveBeenCalledWith("/admin/pavimento-camadas");
  });

  it("propaga a mensagem já traduzida por queries.ts (ex.: RLS)", async () => {
    createCamadaTipoMock.mockResolvedValue({ error: "Acesso negado — verifique se você tem acesso a esta obra." });
    const result = await criarCamadaTipoAction({
      grupo: "estrutura_pavimento",
      nome: "Sub-Base",
      ordem: 1,
      ativo: true,
    });
    expect(result.ok).toBe(false);
    expect(result.error).toContain("Acesso negado");
  });
});

describe("atualizarCamadaTipoAction", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    updateCamadaTipoMock.mockResolvedValue({ ok: true });
  });

  it("rejeita payload inválido", async () => {
    const result = await atualizarCamadaTipoAction(TIPO_ID, {
      grupo: "estrutura_pavimento",
      nome: "",
      ordem: 0,
      ativo: true,
    });
    expect(result.ok).toBe(false);
    expect(updateCamadaTipoMock).not.toHaveBeenCalled();
  });

  it("atualiza com sucesso", async () => {
    const result = await atualizarCamadaTipoAction(TIPO_ID, {
      grupo: "estrutura_pavimento",
      nome: "Sub-Base reforçada",
      ordem: 1,
      ativo: false,
    });
    expect(result).toEqual({ ok: true, id: TIPO_ID });
    expect(revalidatePathMock).toHaveBeenCalledWith("/admin/pavimento-camadas");
  });

  it("propaga erro server-side", async () => {
    updateCamadaTipoMock.mockResolvedValue({ ok: false, error: "Falha ao salvar." });
    const result = await atualizarCamadaTipoAction(TIPO_ID, {
      grupo: "estrutura_pavimento",
      nome: "Sub-Base",
      ordem: 1,
      ativo: true,
    });
    expect(result.ok).toBe(false);
    expect(result.error).toBe("Falha ao salvar.");
  });
});
