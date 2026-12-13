import { describe, it, expect, vi, beforeEach } from "vitest";

/** T-245 C3: recálculo das fichas do traço — simulação para quem escreve, aplicação só para o admin do cliente. */
const autorizarMock = vi.fn();
const podeEscreverMock = vi.fn();
vi.mock("@/lib/auth", () => ({
  podeEscrever: () => podeEscreverMock(),
  SO_CONSULTA: "so consulta",
  requireUser: vi.fn().mockResolvedValue({ id: "u1" }),
  getActiveObraContext: vi.fn().mockResolvedValue({ obraId: "o1" }),
  resolveUserContext: vi.fn(),
  autorizar: () => autorizarMock(),
  podeAdministrar: (c: { isTenantAdmin?: boolean; isPlatformAdmin?: boolean } | null) => Boolean(c && (c.isTenantAdmin || c.isPlatformAdmin)),
}));
const recalcMock = vi.fn();
vi.mock("@/lib/ficha/recalculo_curva", () => ({ recalcularFichasDoTraco: (...a: unknown[]) => recalcMock(...a) }));
vi.mock("@/lib/projeto_dosagem/queries", () => ({ getDosagemById: vi.fn(), updateDosagemStatus: vi.fn(), createDosagem: vi.fn(), updateDosagem: vi.fn() }));
vi.mock("@/lib/gate/queries", () => ({ getGateEfetivo: vi.fn() }));
vi.mock("@/lib/supabase-server", () => ({ createServerClient: async () => ({}) }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

import { recalcularFichasDoTracoAction } from "../actions";

const ID = "d0000000-0000-4000-8000-000000000001";
const fd = (o: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(o)) f.set(k, v);
  return f;
};
const RES = { total: 3, mudariamAbertas: 2, mudariamTerminais: 1, recalculadas: 0, falhas: 0 };

beforeEach(() => {
  podeEscreverMock.mockReset().mockResolvedValue(true);
  autorizarMock.mockReset().mockResolvedValue({ userId: "u1", tenantId: "t1", isTenantAdmin: false, isPlatformAdmin: false });
  recalcMock.mockReset().mockResolvedValue(RES);
});

describe("recalcularFichasDoTracoAction", () => {
  it("simular: quem escreve vê a contagem, sem gravar", async () => {
    const r = await recalcularFichasDoTracoAction(null, fd({ id: ID, modo: "simular" }));
    expect(r).toEqual({ ok: true, simulado: true, resultado: RES });
    expect(recalcMock).toHaveBeenCalledWith({ dosagemId: ID, simular: true });
  });

  it("aplicar: só o admin do cliente", async () => {
    const negado = await recalcularFichasDoTracoAction(null, fd({ id: ID, modo: "aplicar" }));
    expect(negado).toMatchObject({ ok: false });
    expect(recalcMock).not.toHaveBeenCalled();
    autorizarMock.mockResolvedValue({ userId: "u1", tenantId: "t1", isTenantAdmin: true, isPlatformAdmin: false });
    const ok = await recalcularFichasDoTracoAction(null, fd({ id: ID, modo: "aplicar" }));
    expect(ok).toEqual({ ok: true, simulado: false, resultado: RES });
    expect(recalcMock).toHaveBeenCalledWith({ dosagemId: ID, simular: false });
  });

  it("leitor (sem permissão de escrita) não simula nem aplica", async () => {
    podeEscreverMock.mockResolvedValue(false);
    expect(await recalcularFichasDoTracoAction(null, fd({ id: ID, modo: "simular" }))).toEqual({ ok: false, error: "so consulta" });
    expect(recalcMock).not.toHaveBeenCalled();
  });

  it("id inválido ou modo desconhecido é recusado", async () => {
    expect(await recalcularFichasDoTracoAction(null, fd({ id: "x", modo: "simular" }))).toMatchObject({ ok: false });
    expect(await recalcularFichasDoTracoAction(null, fd({ id: ID, modo: "outro" }))).toMatchObject({ ok: false });
    expect(recalcMock).not.toHaveBeenCalled();
  });

  it("erro do recálculo vira mensagem, sem vazar detalhe", async () => {
    recalcMock.mockRejectedValue(new Error("pg: connection refused host=10.0.0.5"));
    const r = await recalcularFichasDoTracoAction(null, fd({ id: ID, modo: "simular" }));
    expect(r).toEqual({ ok: false, error: "Não foi possível recalcular as fichas do traço. Tente de novo." });
  });
});
