import { describe, it, expect, vi, beforeEach } from "vitest";
import { createProducaoEtapaAction } from "../actions";

/**
 * Migration 0271: só admin do cliente e gestor da obra informam o valor unitário em reais. A action recusa o valor
 * enviado por quem não pode, antes de chamar o banco; quem pode segue o caminho normal (a query grava pela RPC).
 */
const podeVerValorMock = vi.fn();
vi.mock("@/lib/auth", () => ({
  podeEscrever: vi.fn().mockResolvedValue(true),
  SO_CONSULTA: "so consulta",
  podeReabrirPeriodo: vi.fn(),
  podeVerValor: (obraId: string) => podeVerValorMock(obraId),
  requireUser: vi.fn().mockResolvedValue({ id: "u1" }),
  requireActiveObra: vi.fn().mockResolvedValue("obra-1"),
}));

const createProducaoEtapaMock = vi.fn();
vi.mock("@/lib/trecho/producao/queries", () => ({
  createProducaoEtapa: (...a: unknown[]) => createProducaoEtapaMock(...a),
}));
vi.mock("@/lib/trecho/periodo/queries", () => ({ updatePeriodoStatus: vi.fn() }));
vi.mock("@/lib/gate/queries", () => ({ getGateEfetivo: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

const G1 = "11111111-1111-1111-1111-111111111111";
const G2 = "22222222-2222-2222-2222-222222222222";

function fd(extra: Record<string, string> = {}): FormData {
  const f = new FormData();
  const base: Record<string, string> = {
    rodovia: "TESTE-001",
    km_inicial: "1",
    km_final: "2",
    sentido: "norte",
    pista: "principal",
    faixa: "faixa_1",
    latitude: "-12.5",
    longitude: "-38.5",
    periodo_medicao_id: G1,
    empreiteira_id: G2,
    etapa_servico: "capa_asfaltica",
    quantidade: "10",
    unidade: "m2",
    ...extra,
  };
  for (const [k, v] of Object.entries(base)) f.append(k, v);
  return f;
}

beforeEach(() => {
  vi.clearAllMocks();
  createProducaoEtapaMock.mockResolvedValue({ id: "pe1" });
});

describe("createProducaoEtapaAction — valor unitário", () => {
  it("ação recusa valor enviado por operador antes de chamar o banco", async () => {
    podeVerValorMock.mockResolvedValue(false);
    const r = await createProducaoEtapaAction(null, fd({ valor_unitario: "12,50" }));
    expect(r).toMatchObject({ ok: false });
    expect(r && !r.ok ? r.error : "").toMatch(/valor/i);
    expect(createProducaoEtapaMock).not.toHaveBeenCalled();
  });

  it("operador sem valor: grava normalmente", async () => {
    podeVerValorMock.mockResolvedValue(false);
    const r = await createProducaoEtapaAction(null, fd());
    expect(r).toEqual({ ok: true, producaoId: "pe1" });
    expect(createProducaoEtapaMock.mock.calls[0][2].valor_unitario).toBeNull();
  });

  it("gestor vê e grava valor: payload leva o valor", async () => {
    podeVerValorMock.mockResolvedValue(true);
    const r = await createProducaoEtapaAction(null, fd({ valor_unitario: "12.5" }));
    expect(r).toEqual({ ok: true, producaoId: "pe1" });
    expect(podeVerValorMock).toHaveBeenCalledWith("obra-1");
    expect(createProducaoEtapaMock.mock.calls[0][2].valor_unitario).toBe(12.5);
  });

  it("lançamento salvo sem valor (RPC falhou): devolve o aviso da query", async () => {
    podeVerValorMock.mockResolvedValue(true);
    createProducaoEtapaMock.mockResolvedValue({ id: "pe1", error: "Lançamento salvo sem valor. Tente informar o valor de novo." });
    const r = await createProducaoEtapaAction(null, fd({ valor_unitario: "12.5" }));
    expect(r).toMatchObject({ ok: false });
    expect(r && !r.ok ? r.error : "").toMatch(/salvo sem valor/i);
  });
});
