import { describe, it, expect, vi, beforeEach } from "vitest";

// T-224 F4 (item 14): ids e escopo chegam do cliente — uuid conferido antes do banco.
const m = {
  salvarLimiteAceite: vi.fn(),
  removerLimiteAceite: vi.fn(),
  removerFeHabilitada: vi.fn(),
  removerGateRegra: vi.fn(),
};
vi.mock("@/lib/auth", () => ({ requireUser: vi.fn().mockResolvedValue({ id: "u1" }) }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/limite_aceite/queries", () => ({
  salvarLimiteAceite: (...a: unknown[]) => m.salvarLimiteAceite(...a),
  removerLimiteAceite: (...a: unknown[]) => m.removerLimiteAceite(...a),
}));
vi.mock("@/lib/fe_habilitada/queries", () => ({
  salvarFeHabilitada: vi.fn(),
  removerFeHabilitada: (...a: unknown[]) => m.removerFeHabilitada(...a),
}));
vi.mock("@/lib/gate/queries", () => ({
  salvarGateRegra: vi.fn(),
  removerGateRegra: (...a: unknown[]) => m.removerGateRegra(...a),
}));

import {
  salvarLimiteAceiteAction,
  removerLimiteAceiteAction,
  removerFeHabilitadaAction,
  removerGateRegraAction,
} from "../actions";
import { LIMITE_TIPOS } from "@/lib/limite_aceite/schema";

const ID = "55555555-5555-4555-8555-555555555555";

describe("T-224 F4 plano-controle — entrada", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    for (const f of Object.values(m)) f.mockResolvedValue({ ok: true, id: ID });
  });

  it.each([
    ["removerLimiteAceiteAction", removerLimiteAceiteAction, m.removerLimiteAceite],
    ["removerFeHabilitadaAction", removerFeHabilitadaAction, m.removerFeHabilitada],
    ["removerGateRegraAction", removerGateRegraAction, m.removerGateRegra],
  ] as const)("%s recusa id que não é uuid", async (_n, action, query) => {
    expect((await action("abc"))?.ok).toBe(false);
    expect(query).not.toHaveBeenCalled();
    expect((await action(ID))?.ok).toBe(true);
  });

  it("salvarLimiteAceiteAction recusa obraId inválido e valores fora de forma", async () => {
    const tipo = LIMITE_TIPOS[0];
    expect((await salvarLimiteAceiteAction({ obraId: "x", tipo, valores: {}, justificativa: "J" }))?.ok).toBe(false);
    const valores = { a: "1" } as unknown as Record<string, number>;
    expect((await salvarLimiteAceiteAction({ obraId: null, tipo, valores, justificativa: "J" }))?.ok).toBe(false);
    expect(m.salvarLimiteAceite).not.toHaveBeenCalled();
  });
});
