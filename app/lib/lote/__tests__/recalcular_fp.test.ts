/**
 * Testes do `recalcularFpLote` — a cola que fecha o circuito do FP (T-32).
 *
 * `recalcularFpLote` conecta `calculaFP` (orquestrador, lê DB + chama motor) a
 * `updateLoteFP` (persiste resultado em lote_usinagem). Testamos a lógica de
 * cola isoladamente: mockamos `getLoteById`/`listEnsaiosByLote` (para
 * controlar o input do calculaFP sem DB) e `updateLoteFP` (para capturar o
 * que seria persistido). O motor `lookup.ts` roda de verdade — validação
 * ponta a ponta do algoritmo.
 *
 * Cenários:
 *   1. Lote com ensaios de teor → FP calculado → persistido como {fp,status,param}.
 *   2. Lote sem ensaios FP → fp=null → persiste null (zera cálculo anterior).
 *   3. Falha na persistência (updateLoteFP erro) → retorna {ok:false, error}.
 */

import { describe, it, expect, vi, beforeEach } from "vitest";

// --- Mocks do módulo DB. Devem ser declarados ANTES do import do SUT
// (`vi.mock` é hoisted para o topo do arquivo pelo vitest). ---

const getLoteByIdMock = vi.fn();
const listEnsaiosByLoteMock = vi.fn();
const updateLoteFPMock = vi.fn();

vi.mock("@/lib/lote/detalhe/queries", () => ({
  getLoteById: (...args: unknown[]) => getLoteByIdMock(...args),
  updateLoteFP: (...args: unknown[]) => updateLoteFPMock(...args),
}));

vi.mock("@/lib/ensaio/queries", () => ({
  listEnsaiosByLote: (...args: unknown[]) => listEnsaiosByLoteMock(...args),
}));

import { recalcularFpLote } from "../calcula_fp";
import type { EnsaioListRow } from "@/lib/ensaio/schema";

const OBRA_ID = "00000000-0000-0000-0000-000000000001";
const LOTE_ID = "00000000-0000-0000-0000-000000000002";

/** Lote fixture — só os campos lidos por calculaFP. */
function loteFixture(
  overrides: Partial<{ cenario_contratual: string; teor_ligante_alvo: number }>
) {
  return {
    id: LOTE_ID,
    teor_ligante_alvo: overrides.teor_ligante_alvo ?? 5.0,
    cenario_contratual:
      (overrides.cenario_contratual as
        | "usinagem_aplicacao"
        | "so_usinagem"
        | "so_aplicacao") ?? "usinagem_aplicacao",
  };
}

/** Ensaio fixture mínimo satisfazendo EnsaioListRow. */
function ensaioFixture(
  tipo: string,
  valor: number,
  id: string
): EnsaioListRow {
  return {
    id,
    data: "2026-08-09",
    familia: "misturas_asfalticas",
    etapa: "usinagem",
    ref_tipo: "lote",
    ref_id: LOTE_ID,
    ref_label: "Lote X",
    tipo,
    norma: "DNIT 035/2006",
    resultado_valor: valor,
    resultado_unidade: "%",
    parecer: "aprovado",
    responsavel: "Lab",
    laboratorio: "Lab Central",
    criado_em: "2026-08-09T12:00:00Z",
  };
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("recalcularFpLote (T-32 — circuito do FP)", () => {
  it("calcula FP e persiste {fp, status, parametroLimitante} com 3 ensaios de teor", async () => {
    // Lote no cenário so_usinagem (só granul+teor) com teor alvo 5,0%.
    // 3 ensaios de teor_de_ligante dentro do limite (5,0 → teor_betume dentro
    // de ±0,3 do alvo) → motor produz FP entre 0,900 e 1,000. O motor exige
    // n≥2 para desvio amostral definido (documentado: ≥3 para estatística).
    getLoteByIdMock.mockResolvedValue(loteFixture({ cenario_contratual: "so_usinagem" }));
    listEnsaiosByLoteMock.mockResolvedValue([
      ensaioFixture("teor_de_ligante", 5.0, "e1"),
      ensaioFixture("teor_de_ligante", 5.0, "e2"),
      ensaioFixture("teor_de_ligante", 5.0, "e3"),
    ]);
    updateLoteFPMock.mockResolvedValue({ ok: true });

    const result = await recalcularFpLote(OBRA_ID, LOTE_ID);

    expect(result).toEqual({ ok: true });

    // updateLoteFP recebeu (loteId, obraId, resultado) — capturamos o 3º arg.
    expect(updateLoteFPMock).toHaveBeenCalledTimes(1);
    const [loteIdArg, obraIdArg, persistido] = updateLoteFPMock.mock.calls[0];
    expect(loteIdArg).toBe(LOTE_ID);
    expect(obraIdArg).toBe(OBRA_ID);
    // FP real calculado pelo motor (0,900–1,000); null NÃO é esperado.
    expect(persistido.fp).not.toBeNull();
    expect(persistido.fp).toBeGreaterThanOrEqual(0.9);
    expect(persistido.fp).toBeLessThanOrEqual(1.0);
    expect(persistido.status).toMatch(
      /^(aprovado|aprovado_com_restricao|reprovado)$/
    );
    expect(typeof persistido.parametroLimitante).toBe("string");
  });

  it("persiste fp=null quando o lote não tem ensaios de parâmetros FP", async () => {
    // Lote no cenário usinagem_aplicacao mas sem nenhum ensaio que mapeie
    // para um parâmetro FP (apenas ensaio de caracterização, fora do FP).
    getLoteByIdMock.mockResolvedValue(
      loteFixture({ cenario_contratual: "usinagem_aplicacao" })
    );
    listEnsaiosByLoteMock.mockResolvedValue([
      ensaioFixture("caracterizacao_cap_50_70", 0, "e-ne"),
    ]);
    updateLoteFPMock.mockResolvedValue({ ok: true });

    const result = await recalcularFpLote(OBRA_ID, LOTE_ID);

    expect(result).toEqual({ ok: true });
    const persistido = updateLoteFPMock.mock.calls[0][2];
    // Sem dados → fp null (zera cálculo anterior, se houver).
    expect(persistido.fp).toBeNull();
    expect(persistido.status).toBeNull();
    expect(persistido.parametroLimitante).toBeNull();
  });

  it("retorna {ok:false, error} quando updateLoteFP falha", async () => {
    getLoteByIdMock.mockResolvedValue(
      loteFixture({ cenario_contratual: "so_usinagem" })
    );
    listEnsaiosByLoteMock.mockResolvedValue([
      ensaioFixture("teor_de_ligante", 5.0, "e1"),
      ensaioFixture("teor_de_ligante", 5.0, "e2"),
      ensaioFixture("teor_de_ligante", 5.0, "e3"),
    ]);
    updateLoteFPMock.mockResolvedValue({
      ok: false,
      error: "Lote não encontrado nesta obra.",
    });

    const result = await recalcularFpLote(OBRA_ID, LOTE_ID);

    expect(result).toEqual({ ok: false, error: "Lote não encontrado nesta obra." });
  });

  it("passa obraId+loteId para getLoteById (RLS scope)", async () => {
    getLoteByIdMock.mockResolvedValue(
      loteFixture({ cenario_contratual: "so_usinagem" })
    );
    listEnsaiosByLoteMock.mockResolvedValue([
      ensaioFixture("teor_de_ligante", 5.0, "e1"),
      ensaioFixture("teor_de_ligante", 5.0, "e2"),
      ensaioFixture("teor_de_ligante", 5.0, "e3"),
    ]);
    updateLoteFPMock.mockResolvedValue({ ok: true });

    await recalcularFpLote(OBRA_ID, LOTE_ID);

    // calculaFP chama getLoteById(loteId, obraId) — nota ordem inversa.
    expect(getLoteByIdMock).toHaveBeenCalledWith(LOTE_ID, OBRA_ID);
    // listEnsaiosByLote(obraId, loteId).
    expect(listEnsaiosByLoteMock).toHaveBeenCalledWith(OBRA_ID, LOTE_ID);
  });
});
