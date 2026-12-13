import { describe, it, expect, vi, beforeEach } from "vitest";
import { atualizarHierarquia, renomearEAtualizarHierarquia, renomearObrasAutomaticas } from "../_renomear";

const rpcMock = vi.fn();
vi.mock("@/lib/supabase-admin", () => ({ createAdminClient: () => ({ rpc: rpcMock }) }));
const warnMock = vi.fn();
vi.mock("@/lib/logger", () => ({ logger: { error: vi.fn(), warn: (...a: unknown[]) => warnMock(...a), info: vi.fn() } }));

const PROJETO = "33333333-3333-3333-3333-333333333333";

beforeEach(() => {
  vi.clearAllMocks();
  rpcMock.mockImplementation((fn: string) =>
    Promise.resolve(
      fn === "obra_renomear_automaticas"
        ? { data: 4, error: null }
        : { data: { trechos_homogeneos: 41, acessos_vinculados: 50 }, error: null }
    )
  );
});

describe("atualizarHierarquia", () => {
  it("chama a função da concessão e devolve as contagens", async () => {
    expect(await atualizarHierarquia(PROJETO)).toEqual({ ok: true, trechos: 41, acessos: 50 });
    expect(rpcMock).toHaveBeenCalledWith("obra_hierarquia_recalcular", { p_projeto: PROJETO });
  });

  it("erro do banco não lança: loga e devolve o aviso", async () => {
    rpcMock.mockResolvedValue({ data: null, error: { code: "XX000", message: "boom" } });
    const r = await atualizarHierarquia(PROJETO);
    expect(r.ok).toBe(false);
    expect(!r.ok && r.aviso).toMatch(/Recalcular a partir da malha/);
    expect(warnMock).toHaveBeenCalled();
  });

  it("exceção na conexão também não lança", async () => {
    rpcMock.mockRejectedValue(new Error("sem conexão"));
    expect((await atualizarHierarquia(PROJETO)).ok).toBe(false);
  });
});

describe("renomearEAtualizarHierarquia", () => {
  it("renomeia e depois atualiza a hierarquia, nesta ordem", async () => {
    const r = await renomearEAtualizarHierarquia(PROJETO);
    expect(r).toEqual({ renomeadas: 4 });
    expect(rpcMock.mock.calls.map((c) => c[0])).toEqual(["obra_renomear_automaticas", "obra_hierarquia_recalcular"]);
  });

  it("falha da hierarquia vira aviso, sem perder a contagem de renomeadas", async () => {
    rpcMock.mockImplementation((fn: string) =>
      Promise.resolve(fn === "obra_renomear_automaticas" ? { data: 2, error: null } : { data: null, error: { message: "boom" } })
    );
    const r = await renomearEAtualizarHierarquia(PROJETO);
    expect(r.renomeadas).toBe(2);
    expect(r.aviso).toMatch(/Recalcular a partir da malha/);
  });
});

describe("renomearObrasAutomaticas (usada pelas importações)", () => {
  it("continua devolvendo só o número, e já atualiza a hierarquia", async () => {
    expect(await renomearObrasAutomaticas(PROJETO)).toBe(4);
    expect(rpcMock).toHaveBeenCalledWith("obra_hierarquia_recalcular", { p_projeto: PROJETO });
  });
});
