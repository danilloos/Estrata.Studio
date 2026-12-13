import { describe, it, expect, vi, beforeEach } from "vitest";
import { createDimensionamentoAction, updateDimensionamentoAction } from "../actions";

/**
 * createDimensionamentoAction / updateDimensionamentoAction (T-68) — testes
 * de parsing/validação/propagação de erro, mesmo padrão de
 * producao/__tests__/actions.test.ts.
 */

const requireUserMock = vi.fn();
const requireActiveObraMock = vi.fn();
vi.mock("@/lib/auth", () => ({ podeEscrever: vi.fn().mockResolvedValue(true), SO_CONSULTA: "so consulta",
  requireUser: () => requireUserMock(),
  requireActiveObra: () => requireActiveObraMock(),
}));

const createDimensionamentoMock = vi.fn();
const updateDimensionamentoMock = vi.fn();
vi.mock("@/lib/pavimento/queries", () => ({
  createDimensionamento: (...args: unknown[]) => createDimensionamentoMock(...args),
  updateDimensionamento: (...args: unknown[]) => updateDimensionamentoMock(...args),
}));

const revalidatePathMock = vi.fn();
vi.mock("next/cache", () => ({
  revalidatePath: (path: string) => revalidatePathMock(path),
}));

const OBRA_ID = "obra-1";
const DIM_ID = "dim-1";
const TRECHO_ID = "trecho-1";
const TIPO_ID = "11111111-1111-1111-1111-111111111111";

function baseFormData(overrides: Record<string, string> = {}): FormData {
  const fd = new FormData();
  const entries: Record<string, string> = {
    rodovia: "BR-116",
    km_inicial: "100",
    km_final: "100.5",
    sentido: "crescente",
    pista: "principal",
    faixa: "faixa_a",
    latitude: "-23.5",
    longitude: "-46.6",
    numero_n: "1500000",
    numero_referencia: "Prancha 42/A",
    projetista_nome: "Eng. Fulana",
    ativo: "on",
    "camada[0][tipo_id]": TIPO_ID,
    "camada[0][espessura_cm]": "20",
    ...overrides,
  };
  for (const [k, v] of Object.entries(entries)) fd.append(k, v);
  return fd;
}

describe("createDimensionamentoAction", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    requireUserMock.mockResolvedValue({ id: "user-1" });
    requireActiveObraMock.mockResolvedValue(OBRA_ID);
    createDimensionamentoMock.mockResolvedValue({ id: DIM_ID });
  });

  it("rejeita quando não há camadas", async () => {
    const fd = baseFormData();
    fd.delete("camada[0][tipo_id]");
    fd.delete("camada[0][espessura_cm]");
    const result = await createDimensionamentoAction(null, fd);
    expect(result?.ok).toBe(false);
    expect(createDimensionamentoMock).not.toHaveBeenCalled();
  });

  it("rejeita numero_n inválido", async () => {
    const fd = baseFormData({ numero_n: "0" });
    const result = await createDimensionamentoAction(null, fd);
    expect(result?.ok).toBe(false);
    if (result && !result.ok) expect(result.fieldErrors?.numero_n).toBeDefined();
  });

  it("cria com sucesso e revalida /dimensionamento", async () => {
    const result = await createDimensionamentoAction(null, baseFormData());
    expect(result).toEqual({ ok: true, id: DIM_ID });
    expect(createDimensionamentoMock).toHaveBeenCalledTimes(1);
    expect(revalidatePathMock).toHaveBeenCalledWith("/dimensionamento");
  });

  it("propaga erro server-side", async () => {
    createDimensionamentoMock.mockResolvedValue({ error: "Falha ao salvar." });
    const result = await createDimensionamentoAction(null, baseFormData());
    expect(result?.ok).toBe(false);
    if (result && !result.ok) expect(result.error).toBe("Falha ao salvar.");
  });
});

describe("updateDimensionamentoAction", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    requireUserMock.mockResolvedValue({ id: "user-1" });
    requireActiveObraMock.mockResolvedValue(OBRA_ID);
    updateDimensionamentoMock.mockResolvedValue({ ok: true });
  });

  it("rejeita quando id ausente", async () => {
    const fd = baseFormData({ trecho_id: TRECHO_ID });
    const result = await updateDimensionamentoAction(null, fd);
    expect(result?.ok).toBe(false);
    expect(updateDimensionamentoMock).not.toHaveBeenCalled();
  });

  it("rejeita quando trecho_id ausente", async () => {
    const fd = baseFormData({ id: DIM_ID });
    const result = await updateDimensionamentoAction(null, fd);
    expect(result?.ok).toBe(false);
    expect(updateDimensionamentoMock).not.toHaveBeenCalled();
  });

  it("atualiza com sucesso e revalida lista + detalhe", async () => {
    const fd = baseFormData({ id: DIM_ID, trecho_id: TRECHO_ID });
    const result = await updateDimensionamentoAction(null, fd);
    expect(result).toEqual({ ok: true, id: DIM_ID });
    expect(updateDimensionamentoMock).toHaveBeenCalledWith(
      DIM_ID,
      OBRA_ID,
      TRECHO_ID,
      expect.any(Object),
      expect.any(Object),
      expect.any(Array)
    );
    expect(revalidatePathMock).toHaveBeenCalledWith("/dimensionamento");
    expect(revalidatePathMock).toHaveBeenCalledWith(`/dimensionamento/${DIM_ID}`);
  });

  it("propaga erro server-side", async () => {
    updateDimensionamentoMock.mockResolvedValue({ ok: false, error: "Acesso negado." });
    const fd = baseFormData({ id: DIM_ID, trecho_id: TRECHO_ID });
    const result = await updateDimensionamentoAction(null, fd);
    expect(result?.ok).toBe(false);
    if (result && !result.ok) expect(result.error).toBe("Acesso negado.");
  });
});
