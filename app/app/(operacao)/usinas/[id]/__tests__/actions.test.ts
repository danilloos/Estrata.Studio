import { describe, it, expect, vi, beforeEach } from "vitest";
import {
  criarAjusteRapAction,
  criarTanqueLiganteAction,
  definirDensidadeTanqueAction,
  desativarTanqueLiganteAction,
} from "../actions";

const requireUserMock = vi.fn();
const requireActiveObraMock = vi.fn();
const podeGerirUsinaMock = vi.fn();
vi.mock("@/lib/auth", () => ({
  podeGerirUsina: (obra: string) => podeGerirUsinaMock(obra),
  requireUser: () => requireUserMock(),
  requireActiveObra: () => requireActiveObraMock(),
}));

const createAjusteRapMock = vi.fn();
vi.mock("@/lib/estoque_rap/queries", () => ({
  createAjusteRap: (...args: unknown[]) => createAjusteRapMock(...args),
}));

const getUsinaByIdMock = vi.fn();
vi.mock("@/lib/usina/queries", () => ({
  getUsinaById: (...args: unknown[]) => getUsinaByIdMock(...args),
}));

const createTanqueLiganteMock = vi.fn();
const desativarTanqueLiganteMock = vi.fn();
const definirDensidadeTanqueMock = vi.fn();
vi.mock("@/lib/tanque_ligante/queries", () => ({
  createTanqueLigante: (...args: unknown[]) => createTanqueLiganteMock(...args),
  desativarTanqueLigante: (...args: unknown[]) => desativarTanqueLiganteMock(...args),
  definirDensidadeTanque: (...args: unknown[]) => definirDensidadeTanqueMock(...args),
}));

const revalidatePathMock = vi.fn();
vi.mock("next/cache", () => ({
  revalidatePath: (path: string) => revalidatePathMock(path),
}));

const OBRA_ID = "obra-1";
const USINA_ID = "11111111-1111-1111-1111-111111111111";
const LIGANTE_ID = "22222222-2222-2222-2222-222222222222";

function validRap(overrides: Record<string, unknown> = {}) {
  return { modo: "entrada", quantidade_m3: 3.5, motivo: "Medição topográfica", ...overrides };
}

function validTanque(overrides: Record<string, unknown> = {}) {
  return { ligante_id: LIGANTE_ID, codigo: "TQ-01", capacidade_m3: 50, ...overrides };
}

beforeEach(() => {
  vi.clearAllMocks();
  requireUserMock.mockResolvedValue({ id: "user-1" });
  requireActiveObraMock.mockResolvedValue(OBRA_ID);
  podeGerirUsinaMock.mockResolvedValue(true);
  getUsinaByIdMock.mockResolvedValue({ id: USINA_ID, nome: "Usina Central" });
  createAjusteRapMock.mockResolvedValue({ id: "rae-1" });
  createTanqueLiganteMock.mockResolvedValue({ id: "tanque-1" });
  desativarTanqueLiganteMock.mockResolvedValue({ ok: true });
  definirDensidadeTanqueMock.mockResolvedValue({ ok: true });
});

describe("criarAjusteRapAction", () => {
  it("rejeita quantidade_m3 <= 0", async () => {
    const result = await criarAjusteRapAction(USINA_ID, validRap({ quantidade_m3: 0 }));
    expect(result.ok).toBe(false);
    expect(result.fieldErrors?.quantidade_m3).toBeDefined();
  });

  it("rejeita usina fora da obra do cookie (defense-in-depth)", async () => {
    getUsinaByIdMock.mockResolvedValue(null);
    const result = await criarAjusteRapAction(USINA_ID, validRap());
    expect(result.ok).toBe(false);
    expect(result.error).toContain("Usina não encontrada");
    expect(createAjusteRapMock).not.toHaveBeenCalled();
  });

  it("cria com sucesso, converte pro delta assinado e revalida os saldos", async () => {
    const result = await criarAjusteRapAction(USINA_ID, validRap({ modo: "saida", quantidade_m3: 3.5 }));
    expect(result).toEqual({ ok: true, id: "rae-1" });
    expect(createAjusteRapMock).toHaveBeenCalledWith({
      obra_id: OBRA_ID,
      usina_id: USINA_ID,
      quantidade_m3: -3.5,
      motivo: "Medição topográfica",
    });
    expect(revalidatePathMock).toHaveBeenCalledWith(`/usinas/${USINA_ID}`);
    expect(revalidatePathMock).toHaveBeenCalledWith("/usinas");
  });

  it("propaga erro server-side (ex.: RLS)", async () => {
    createAjusteRapMock.mockResolvedValue({ error: "Acesso negado." });
    const result = await criarAjusteRapAction(USINA_ID, validRap());
    expect(result.ok).toBe(false);
    expect(result.error).toBe("Acesso negado.");
  });
});

describe("criarTanqueLiganteAction (T-104)", () => {
  it("rejeita payload inválido sem chamar a query", async () => {
    const result = await criarTanqueLiganteAction(USINA_ID, validTanque({ codigo: "" }));
    expect(result.ok).toBe(false);
    expect(createTanqueLiganteMock).not.toHaveBeenCalled();
  });

  it("rejeita usina fora da obra do cookie (defense-in-depth)", async () => {
    getUsinaByIdMock.mockResolvedValue(null);
    const result = await criarTanqueLiganteAction(USINA_ID, validTanque());
    expect(result.ok).toBe(false);
    expect(result.error).toContain("Usina não encontrada");
    expect(createTanqueLiganteMock).not.toHaveBeenCalled();
  });

  it("cria com sucesso e revalida o drill-down da usina", async () => {
    const result = await criarTanqueLiganteAction(USINA_ID, validTanque());
    expect(result).toEqual({ ok: true, id: "tanque-1" });
    expect(createTanqueLiganteMock).toHaveBeenCalledWith({
      obra_id: OBRA_ID,
      usina_id: USINA_ID,
      ligante_id: LIGANTE_ID,
      codigo: "TQ-01",
      capacidade_m3: 50,
      densidade_estoque_kgm3: null,
      observacao: null,
    });
    expect(revalidatePathMock).toHaveBeenCalledWith(`/usinas/${USINA_ID}`);
  });

  it("propaga erro server-side (ex.: código duplicado)", async () => {
    createTanqueLiganteMock.mockResolvedValue({ error: "Já existe um tanque com este código." });
    const result = await criarTanqueLiganteAction(USINA_ID, validTanque());
    expect(result.ok).toBe(false);
    expect(result.error).toBe("Já existe um tanque com este código.");
  });
});

describe("desativarTanqueLiganteAction (T-104)", () => {
  it("rejeita usina fora da obra do cookie (defense-in-depth)", async () => {
    getUsinaByIdMock.mockResolvedValue(null);
    const result = await desativarTanqueLiganteAction(USINA_ID, "tanque-1");
    expect(result.ok).toBe(false);
    expect(desativarTanqueLiganteMock).not.toHaveBeenCalled();
  });

  it("desativa com sucesso e revalida o drill-down da usina", async () => {
    const result = await desativarTanqueLiganteAction(USINA_ID, "tanque-1");
    expect(result).toEqual({ ok: true });
    expect(desativarTanqueLiganteMock).toHaveBeenCalledWith("tanque-1");
    expect(revalidatePathMock).toHaveBeenCalledWith(`/usinas/${USINA_ID}`);
  });

  it("propaga erro server-side", async () => {
    desativarTanqueLiganteMock.mockResolvedValue({ ok: false, error: "Acesso negado." });
    const result = await desativarTanqueLiganteAction(USINA_ID, "tanque-1");
    expect(result.ok).toBe(false);
    expect(result.error).toBe("Acesso negado.");
  });
});

describe("definirDensidadeTanqueAction", () => {
  it("grava em kg/m³ no tanque desta usina; vazio apaga", async () => {
    expect(await definirDensidadeTanqueAction(USINA_ID, "tanque-1", { densidade20: "1,012" })).toEqual({ ok: true });
    expect(definirDensidadeTanqueMock).toHaveBeenLastCalledWith(USINA_ID, "tanque-1", 1012);
    expect(revalidatePathMock).toHaveBeenCalledWith(`/usinas/${USINA_ID}`);
    await definirDensidadeTanqueAction(USINA_ID, "tanque-1", { densidade20: "" });
    expect(definirDensidadeTanqueMock).toHaveBeenLastCalledWith(USINA_ID, "tanque-1", null);
  });

  it("valor fora da faixa e usina de outra obra não gravam", async () => {
    expect(await definirDensidadeTanqueAction(USINA_ID, "tanque-1", { densidade20: "850" })).toMatchObject({ ok: false, fieldErrors: { densidade20: "Informe a densidade a 20 °C em kg/m³, entre 900 e 1.100." } });
    getUsinaByIdMock.mockResolvedValue(null);
    expect((await definirDensidadeTanqueAction(USINA_ID, "tanque-1", { densidade20: "1012" })).ok).toBe(false);
    expect(definirDensidadeTanqueMock).not.toHaveBeenCalled();
  });
});

describe("quem não gere a usina (operador)", () => {
  it("as quatro ações recusam com frase clara e nada é gravado", async () => {
    podeGerirUsinaMock.mockResolvedValue(false);
    const erro = { ok: false, error: "Só o administrador ou o gestor da obra muda os tanques e o saldo de RAP da usina." };
    expect(await criarAjusteRapAction(USINA_ID, validRap())).toEqual(erro);
    expect(await criarTanqueLiganteAction(USINA_ID, validTanque())).toEqual(erro);
    expect(await definirDensidadeTanqueAction(USINA_ID, "t1", { densidade20: "1010" })).toEqual(erro);
    expect(await desativarTanqueLiganteAction(USINA_ID, "t1")).toEqual(erro);
    expect(podeGerirUsinaMock).toHaveBeenCalledWith(OBRA_ID);
    for (const gravar of [createAjusteRapMock, createTanqueLiganteMock, definirDensidadeTanqueMock, desativarTanqueLiganteMock]) expect(gravar).not.toHaveBeenCalled();
  });
});
