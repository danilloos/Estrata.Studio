import { describe, it, expect, vi, beforeEach } from "vitest";
import { definirValorProducaoAction } from "../actions";

/**
 * "Informar valor" na lista de produção: só quem vê o valor (`podeVerValor`, a mesma função que mostra o botão).
 * A action recusa quem não pode antes de chamar o banco; quem pode chama a RPC pela query e revalida a lista.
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

const definirValorMock = vi.fn();
vi.mock("@/lib/trecho/producao/queries", () => ({
  createProducaoEtapa: vi.fn(),
  definirValorProducao: (...a: unknown[]) => definirValorMock(...a),
}));
vi.mock("@/lib/trecho/periodo/queries", () => ({ updatePeriodoStatus: vi.fn() }));
vi.mock("@/lib/gate/queries", () => ({ getGateEfetivo: vi.fn() }));
const revalidatePathMock = vi.fn();
vi.mock("next/cache", () => ({ revalidatePath: (p: string) => revalidatePathMock(p) }));

const G1 = "11111111-1111-1111-1111-111111111111";
const G2 = "22222222-2222-2222-2222-222222222222";

function fd(extra: Record<string, string> = {}): FormData {
  const f = new FormData();
  const base: Record<string, string> = { producaoId: G2, periodoId: G1, valor_unitario: "12,50", ...extra };
  for (const [k, v] of Object.entries(base)) f.append(k, v);
  return f;
}

beforeEach(() => {
  vi.clearAllMocks();
  definirValorMock.mockResolvedValue({});
});

describe("definirValorProducaoAction", () => {
  it("recusa quem não vê valor sem chamar o banco", async () => {
    podeVerValorMock.mockResolvedValue(false);
    const r = await definirValorProducaoAction(null, fd());
    expect(r).toMatchObject({ ok: false });
    expect(definirValorMock).not.toHaveBeenCalled();
    expect(revalidatePathMock).not.toHaveBeenCalled();
  });

  it("gestor: chama a query com o id e o valor em número e revalida a lista do período", async () => {
    podeVerValorMock.mockResolvedValue(true);
    const r = await definirValorProducaoAction(null, fd());
    expect(r).toEqual({ ok: true });
    expect(podeVerValorMock).toHaveBeenCalledWith("obra-1");
    expect(definirValorMock).toHaveBeenCalledWith(G2, 12.5);
    expect(revalidatePathMock).toHaveBeenCalledWith(`/producao/${G1}`);
  });

  it("valor vazio, negativo ou com mais de 2 casas: recusa antes do banco", async () => {
    podeVerValorMock.mockResolvedValue(true);
    for (const v of ["", "-1", "12,505"]) {
      const r = await definirValorProducaoAction(null, fd({ valor_unitario: v }));
      expect(r).toMatchObject({ ok: false });
    }
    expect(definirValorMock).not.toHaveBeenCalled();
  });

  it("erro do banco volta como frase e não revalida", async () => {
    podeVerValorMock.mockResolvedValue(true);
    definirValorMock.mockResolvedValue({ error: "O período não está aberto." });
    const r = await definirValorProducaoAction(null, fd());
    expect(r).toEqual({ ok: false, error: "O período não está aberto." });
    expect(revalidatePathMock).not.toHaveBeenCalled();
  });
});
