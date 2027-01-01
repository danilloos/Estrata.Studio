import { describe, it, expect, vi, beforeEach } from "vitest";
import { criarFresagemAction, atualizarFresagemAction } from "../actions";

const requireUserMock = vi.fn();
const requireActiveObraMock = vi.fn();
vi.mock("@/lib/auth", () => ({ podeEscrever: vi.fn().mockResolvedValue(true), SO_CONSULTA: "so consulta",
  requireUser: () => requireUserMock(),
  requireActiveObra: () => requireActiveObraMock(),
}));

const createFresagemMock = vi.fn();
const updateFresagemMock = vi.fn();
vi.mock("@/lib/fresagem/queries", () => ({
  createFresagem: (...args: unknown[]) => createFresagemMock(...args),
  updateFresagem: (...args: unknown[]) => updateFresagemMock(...args),
}));

const revalidatePathMock = vi.fn();
vi.mock("next/cache", () => ({
  revalidatePath: (path: string) => revalidatePathMock(path),
}));

const OBRA_ID = "obra-1";
const EMPREITEIRA_ID = "11111111-1111-1111-1111-111111111111";
const EQUIPAMENTO_ID = "22222222-2222-2222-2222-222222222222";
const PATIO_ID = "33333333-3333-3333-3333-333333333333";

function validFormData(overrides: Record<string, string> = {}): FormData {
  const fields: Record<string, string> = {
    rodovia: "BR-116",
    km_inicial: "100",
    km_final: "105",
    sentido: "crescente",
    pista: "principal",
    faixa: "faixa_a",
    latitude: "-23.5",
    longitude: "-46.6",
    empreiteira_id: EMPREITEIRA_ID,
    equipamento_id: EQUIPAMENTO_ID,
    destino_tipo: "patio",
    patio_id: PATIO_ID,
    data: "2026-08-21",
    hora: "14:30",
    medida: "volume_solto",
    quantidade: "50",
    largura_m: "3.5",
    placa_caminhao: "ABC1234",
    ...overrides,
  };
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) fd.append(k, v);
  return fd;
}

beforeEach(() => {
  vi.clearAllMocks();
  requireUserMock.mockResolvedValue({ id: "user-1" });
  requireActiveObraMock.mockResolvedValue(OBRA_ID);
  createFresagemMock.mockResolvedValue({ id: "fresagem-1" });
  updateFresagemMock.mockResolvedValue({ ok: true });
});

describe("criarFresagemAction", () => {
  it("rejeita placa inválida sem chamar a query", async () => {
    const result = await criarFresagemAction(null, validFormData({ placa_caminhao: "xx" }));
    expect(result?.ok).toBe(false);
    expect(createFresagemMock).not.toHaveBeenCalled();
  });

  it("cria com sucesso e revalida a listagem", async () => {
    const result = await criarFresagemAction(null, validFormData());
    expect(result).toEqual({ ok: true, id: "fresagem-1" });
    expect(createFresagemMock).toHaveBeenCalledWith(
      OBRA_ID,
      expect.objectContaining({ rodovia: "BR-116" }),
      expect.objectContaining({ empreiteira_id: EMPREITEIRA_ID, medida: "volume_solto", massa_t: null, volume_m3: 50 }),
      { lat: null, lng: null }
    );
    expect(revalidatePathMock).toHaveBeenCalledWith("/fresagem");
  });

  it("propaga geo capturada no submit", async () => {
    await criarFresagemAction(null, validFormData({ capturado_lat: "-23.5", capturado_lng: "-46.6" }));
    expect(createFresagemMock).toHaveBeenCalledWith(
      OBRA_ID,
      expect.anything(),
      expect.anything(),
      { lat: -23.5, lng: -46.6 }
    );
  });

  it("propaga erro server-side", async () => {
    createFresagemMock.mockResolvedValue({ error: "Falha ao salvar." });
    const result = await criarFresagemAction(null, validFormData());
    expect(result?.ok).toBe(false);
  });
});

describe("atualizarFresagemAction", () => {
  function updateFormData(overrides: Record<string, string> = {}): FormData {
    const fields: Record<string, string> = {
      id: "fresagem-1",
      medida: "peso",
      quantidade: "60",
      largura_m: "4",
      placa_caminhao: "ABC1234",
      ...overrides,
    };
    const fd = new FormData();
    for (const [k, v] of Object.entries(fields)) fd.append(k, v);
    return fd;
  }

  it("rejeita sem id", async () => {
    const fd = new FormData();
    fd.append("quantidade", "60");
    const result = await atualizarFresagemAction(null, fd);
    expect(result?.ok).toBe(false);
    expect(updateFresagemMock).not.toHaveBeenCalled();
  });

  it("atualiza com sucesso e revalida listagem+detalhe", async () => {
    const result = await atualizarFresagemAction(null, updateFormData());
    expect(result).toEqual({ ok: true, id: "fresagem-1" });
    expect(updateFresagemMock).toHaveBeenCalledWith(
      "fresagem-1",
      OBRA_ID,
      expect.objectContaining({ medida: "peso", quantidade: 60, largura_m: 4, placa_caminhao: "ABC1234" }),
      { lat: null, lng: null }
    );
    expect(revalidatePathMock).toHaveBeenCalledWith("/fresagem");
    expect(revalidatePathMock).toHaveBeenCalledWith("/fresagem/fresagem-1");
  });

  it("propaga erro server-side", async () => {
    updateFresagemMock.mockResolvedValue({ ok: false, error: "Acesso negado." });
    const result = await atualizarFresagemAction(null, updateFormData());
    expect(result?.ok).toBe(false);
  });
});
