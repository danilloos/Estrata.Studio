import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * Testes de `getFichaResumoByNfe` + `updateNfeStatus` (unificação NF-e +
 * Recebimento de Carga, 2026-08-27). Mock próprio — o builder compartilhado
 * de `queries.test.ts` não cobre `maybeSingle()`/`update()`.
 */

let selectResult: { data: unknown; error: unknown } = { data: null, error: null };
let updateResult: { error: unknown } = { error: null };
const updateEqSpy = vi.fn();

const supabaseMock = {
  from: (_table: string) => ({
    select: () => ({
      eq: () => ({
        is: () => ({
          maybeSingle: async () => selectResult,
        }),
      }),
    }),
    update: (patch: unknown) => ({
      eq: (...args: unknown[]) => {
        updateEqSpy(patch, ...args);
        return {
          eq: async () => updateResult,
        };
      },
    }),
  }),
};

vi.mock("@/lib/supabase-server", () => ({
  createServerClient: async () => supabaseMock,
}));
vi.mock("@/lib/logger", () => ({
  logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn() },
}));

import { getFichaResumoByNfe, updateNfeStatus } from "../queries";

describe("getFichaResumoByNfe", () => {
  beforeEach(() => {
    selectResult = { data: null, error: null };
  });

  it("retorna null quando a NF-e não tem ficha vinculada", async () => {
    const result = await getFichaResumoByNfe("nfe-1");
    expect(result).toBeNull();
  });

  it("retorna null em erro (sem lançar)", async () => {
    selectResult = { data: null, error: { message: "boom" } };
    const result = await getFichaResumoByNfe("nfe-1");
    expect(result).toBeNull();
  });

  it("retorna o resumo quando existe ficha vinculada", async () => {
    selectResult = {
      data: {
        id: "ficha-1",
        unique_id: "FE17-2026-000001",
        codigo_exibicao: "PCS-000001",
        fe_code: "FE17",
        status: "em_ensaio",
        parecer: null,
      },
      error: null,
    };
    const result = await getFichaResumoByNfe("nfe-1");
    expect(result).toEqual({
      id: "ficha-1",
      unique_id: "FE17-2026-000001",
      codigo_exibicao: "PCS-000001",
      fe_code: "FE17",
      status: "em_ensaio",
      parecer: null,
    });
  });
});

describe("updateNfeStatus", () => {
  beforeEach(() => {
    updateResult = { error: null };
    updateEqSpy.mockClear();
  });

  it("atualiza o status e retorna ok", async () => {
    const result = await updateNfeStatus("nfe-1", "obra-1", "valido");
    expect(result.ok).toBe(true);
    expect(updateEqSpy).toHaveBeenCalledWith({ status: "valido" }, "id", "nfe-1");
  });

  it("retorna erro sem lançar quando o update falha", async () => {
    updateResult = { error: { message: "falhou" } };
    const result = await updateNfeStatus("nfe-1", "obra-1", "bloqueado");
    expect(result.ok).toBe(false);
    expect(result.error).toBe("falhou");
  });
});
