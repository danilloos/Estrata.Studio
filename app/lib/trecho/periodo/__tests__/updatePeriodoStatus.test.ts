import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * T-272 F7 (DECISÃO-109/114): `updatePeriodoStatus` ao reabrir período `fechado` — exige a justificativa
 * (>= JUSTIFICATIVA_MIN), grava `justificativa_reabertura`, limpa `fechado_em`/`valor_acumulado`, e traduz o
 * erro da trigger (23514/42501) pelo classificador compartilhado.
 */
let statusAtual = "fechado";
let updateError: { code?: string; message?: string } | null = null;
const updateMock = vi.fn();
const rpcMock = vi.fn();
const ordem: string[] = [];
const lidas: string[] = [];
const rpcResult = { data: null, error: null };

function selectChain() {
  const c: Record<string, unknown> = {};
  for (const m of ["eq", "is", "select"]) c[m] = () => c;
  c.maybeSingle = () => Promise.resolve({ data: { id: "p1", status: statusAtual }, error: null });
  return c;
}

vi.mock("@/lib/supabase-server", () => ({
  createServerClient: async () => ({
    rpc: (nome: string, args: unknown) => {
      ordem.push(`rpc:${nome}`);
      rpcMock(nome, args);
      return Promise.resolve(rpcResult);
    },
    from: (tabela: string) => ({
      select: () => {
        lidas.push(tabela);
        return selectChain();
      },
      update: (patch: unknown) => {
        ordem.push("update");
        updateMock(patch);
        const c: Record<string, unknown> = {};
        c.eq = () => c;
        c.then = (res: (v: unknown) => unknown) => res({ error: updateError });
        return c;
      },
    }),
  }),
}));
vi.mock("@/lib/auth", () => ({ requireUser: vi.fn() }));
vi.mock("@/lib/tenant", () => ({ resolveTenantId: vi.fn() }));
vi.mock("server-only", () => ({}));

import { updatePeriodoStatus } from "../queries";

describe("updatePeriodoStatus — reabrir período fechado", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    statusAtual = "fechado";
    updateError = null;
    ordem.length = 0;
    lidas.length = 0;
  });

  it("sem justificativa (ou com 9 caracteres): recusa e não escreve", async () => {
    for (const j of [undefined, "", "   ", "123456789"]) {
      const r = await updatePeriodoStatus("p1", "o1", "aberto", j);
      expect(r.error).toMatch(/justifique a reabertura/i);
    }
    expect(updateMock).not.toHaveBeenCalled();
  });

  it("com justificativa: grava o texto (sem espaços nas pontas) e limpa o que o fechamento congelou", async () => {
    const r = await updatePeriodoStatus("p1", "o1", "aberto", "  Erro de medição na base do trecho ");
    expect(r.error).toBeUndefined();
    expect(updateMock).toHaveBeenCalledWith(
      expect.objectContaining({
        status: "aberto",
        fechado_em: null,
        justificativa_reabertura: "Erro de medição na base do trecho",
      })
    );
    // 0271: a trigger limpa o valor; o app nunca escreve a coluna.
    expect(updateMock.mock.calls[0][0]).not.toHaveProperty("valor_acumulado");
    expect(rpcMock).not.toHaveBeenCalled();
  });

  it("fechar: só troca o status; não lê produção, não chama RPC e nunca grava valor_acumulado (a trigger calcula)", async () => {
    statusAtual = "em_fechamento";
    const r = await updatePeriodoStatus("p1", "o1", "fechado");
    expect(r.error).toBeUndefined();
    expect(r.id).toBe("p1");
    expect(updateMock.mock.calls[0][0]).toMatchObject({ status: "fechado" });
    expect(updateMock.mock.calls[0][0]).not.toHaveProperty("valor_acumulado");
    expect(rpcMock).not.toHaveBeenCalled();
    expect(lidas).not.toContain("producao_etapa");
    expect(ordem).toEqual(["update"]);
  });

  it("reabrir de em_fechamento não grava justificativa_reabertura (a trigger não pede)", async () => {
    statusAtual = "em_fechamento";
    await updatePeriodoStatus("p1", "o1", "aberto", "Voltar para conferir lançamentos");
    expect(updateMock.mock.calls[0][0]).not.toHaveProperty("justificativa_reabertura");
  });

  it("erro 23514 da trigger vira frase do período, não a de 'sentido, pista, faixa'", async () => {
    updateError = { code: "23514", message: "Reabrir o período exige uma justificativa nova" };
    const r = await updatePeriodoStatus("p1", "o1", "aberto", "Erro de medição na base do trecho");
    expect(r.error).toMatch(/justificativa/i);
    expect(r.error).not.toMatch(/sentido/i);
  });

  it("23514 ao reabrir fechado: frase da justificativa repetida", async () => {
    updateError = { code: "23514", message: "Reabrir o período exige uma justificativa nova" };
    const r = await updatePeriodoStatus("p1", "o1", "aberto", "Erro de medição na base do trecho");
    expect(r.error).toBe("Use uma justificativa diferente da reabertura anterior.");
  });

  it("23514 em outra transição (fechar, em_fechamento): mantém a frase antiga", async () => {
    statusAtual = "em_fechamento";
    updateError = { code: "23514", message: "check" };
    const r = await updatePeriodoStatus("p1", "o1", "aberto", "Voltar para conferir lançamentos");
    expect(r.error).toMatch(/O banco recusou a troca de status/);
  });

  it("erro 42501 (não é admin nem gestor) vira acesso negado", async () => {
    updateError = { code: "42501", message: "Só o admin do cliente ou o gestor" };
    const r = await updatePeriodoStatus("p1", "o1", "aberto", "Erro de medição na base do trecho");
    expect(r.error).toMatch(/acesso negado/i);
  });
});
