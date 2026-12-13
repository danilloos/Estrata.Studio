import { describe, it, expect, vi, beforeEach } from "vitest";
import { criarPeriodoMedicaoAction } from "../actions";

/**
 * criarPeriodoMedicaoAction (T-29.D) — testes da server action de abertura
 * de novo período de medição.
 *
 * Cobre: validação zod, propagação de erro server-side, sucesso com
 * revalidatePath chamado.
 */

const requireUserMock = vi.fn();
const requireActiveObraMock = vi.fn();
vi.mock("@/lib/auth", () => ({ podeEscrever: vi.fn().mockResolvedValue(true), SO_CONSULTA: "so consulta",
  requireUser: () => requireUserMock(),
  requireActiveObra: () => requireActiveObraMock(),
}));

const createPeriodoMedicaoMock = vi.fn();
vi.mock("@/lib/trecho/periodo/queries", () => ({
  createPeriodoMedicao: (...args: unknown[]) =>
    createPeriodoMedicaoMock(...args),
}));

const revalidatePathMock = vi.fn();
vi.mock("next/cache", () => ({
  revalidatePath: (path: string) => revalidatePathMock(path),
}));

const OBRA_ID = "obra-1";
const EMPREITEIRA_ID = "33333333-3333-3333-3333-333333333333";

describe("criarPeriodoMedicaoAction", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    requireUserMock.mockResolvedValue({ id: "user-1" });
    requireActiveObraMock.mockResolvedValue(OBRA_ID);
    createPeriodoMedicaoMock.mockResolvedValue({ id: "periodo-novo" });
  });

  it("rejeita mes_referencia com formato inválido", async () => {
    const result = await criarPeriodoMedicaoAction({
      mes_referencia: "07/2026",
      empreiteira_id: EMPREITEIRA_ID,
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.fieldErrors?.mes_referencia).toBeDefined();
    expect(createPeriodoMedicaoMock).not.toHaveBeenCalled();
  });

  it("rejeita empreiteira_id inválido", async () => {
    const result = await criarPeriodoMedicaoAction({
      mes_referencia: "2026-07-01",
      empreiteira_id: "não-é-uuid",
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.fieldErrors?.empreiteira_id).toBeDefined();
  });

  it("abre o período e revalida /producao", async () => {
    const result = await criarPeriodoMedicaoAction({
      mes_referencia: "2026-07-01",
      empreiteira_id: EMPREITEIRA_ID,
    });
    expect(result).toEqual({ ok: true, periodoId: "periodo-novo" });
    expect(createPeriodoMedicaoMock).toHaveBeenCalledWith(
      OBRA_ID,
      EMPREITEIRA_ID,
      "2026-07-01"
    );
    expect(revalidatePathMock).toHaveBeenCalledWith("/producao");
  });

  it("propaga erro server-side (ex.: período já existe no mês)", async () => {
    createPeriodoMedicaoMock.mockResolvedValue({
      error: "Já existe um período aberto para esta empreiteira neste mês.",
    });
    const result = await criarPeriodoMedicaoAction({
      mes_referencia: "2026-07-01",
      empreiteira_id: EMPREITEIRA_ID,
    });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error).toMatch(/já existe um período/i);
    }
    expect(revalidatePathMock).not.toHaveBeenCalled();
  });
});
