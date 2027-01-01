import { describe, it, expect, vi, beforeEach } from "vitest";
import { criarTransferenciaRapAction } from "../actions";

const requireUserMock = vi.fn();
const requireActiveObraMock = vi.fn();
vi.mock("@/lib/auth", () => ({ podeEscrever: vi.fn().mockResolvedValue(true), SO_CONSULTA: "so consulta",
  requireUser: () => requireUserMock(),
  requireActiveObra: () => requireActiveObraMock(),
}));

const createTransferenciaRapMock = vi.fn();
vi.mock("@/lib/transferencia_rap/queries", () => ({
  createTransferenciaRap: (...args: unknown[]) => createTransferenciaRapMock(...args),
}));

const revalidatePathMock = vi.fn();
vi.mock("next/cache", () => ({
  revalidatePath: (path: string) => revalidatePathMock(path),
}));

const OBRA_ID = "obra-1";
const PILHA_ID = "11111111-1111-1111-1111-111111111111";
const USINA_ID = "22222222-2222-2222-2222-222222222222";

function validFormData(overrides: Record<string, string> = {}): FormData {
  const fields: Record<string, string> = {
    pilha_origem_id: PILHA_ID,
    usina_destino_id: USINA_ID,
    data: "2026-08-30",
    hora: "10:00",
    medida: "volume_solto",
    quantidade: "12",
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
  createTransferenciaRapMock.mockResolvedValue({ id: "transf-1" });
});

describe("criarTransferenciaRapAction", () => {
  it("rejeita placa inválida sem chamar a query", async () => {
    const result = await criarTransferenciaRapAction(null, validFormData({ placa_caminhao: "xx" }));
    expect(result?.ok).toBe(false);
    expect(createTransferenciaRapMock).not.toHaveBeenCalled();
  });

  it("cria com sucesso e revalida a listagem", async () => {
    const result = await criarTransferenciaRapAction(null, validFormData());
    expect(result).toEqual({ ok: true, id: "transf-1" });
    expect(createTransferenciaRapMock).toHaveBeenCalledWith(
      expect.objectContaining({ pilha_origem_id: PILHA_ID, usina_destino_id: USINA_ID, medida: "volume_solto", massa_t: null, volume_m3: 12, obra_id: OBRA_ID }),
      { lat: null, lng: null }
    );
    expect(revalidatePathMock).toHaveBeenCalledWith("/rap/transferencias");
  });

  it("propaga geo capturada no submit", async () => {
    await criarTransferenciaRapAction(null, validFormData({ capturado_lat: "-23.5", capturado_lng: "-46.6" }));
    expect(createTransferenciaRapMock).toHaveBeenCalledWith(
      expect.anything(),
      { lat: -23.5, lng: -46.6 }
    );
  });

  it("propaga erro server-side", async () => {
    createTransferenciaRapMock.mockResolvedValue({ error: "Falha ao salvar." });
    const result = await criarTransferenciaRapAction(null, validFormData());
    expect(result?.ok).toBe(false);
  });
});
