/**
 * T-214 D2 — comportamento: com `podeEscrever()` negando (papel leitor), a
 * action devolve `SO_CONSULTA` e não chama o client/queries de escrita.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  updateLoteStatus: vi.fn(),
  createTarefa: vi.fn(),
  updateTarefaStatus: vi.fn(),
}));

vi.mock("@/lib/auth", () => ({
  requireUser: vi.fn(async () => ({ id: "user-1" })),
  requireActiveObra: vi.fn(async () => "obra-1"),
  resolveUserContext: vi.fn(),
  podeEscrever: vi.fn(async () => false),
  SO_CONSULTA: "so consulta",
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/supabase-server", () => ({ createServerClient: vi.fn() }));
vi.mock("@/lib/lote/queries", () => ({
  getLoteById: vi.fn(),
  updateLoteStatus: h.updateLoteStatus,
}));
vi.mock("@/lib/tarefa/queries", () => ({
  createTarefa: h.createTarefa,
  updateTarefaStatus: h.updateTarefaStatus,
}));

import { moverTarefaAction } from "../minhas-tarefas/actions";
import { podeEscrever } from "@/lib/auth";

describe("leitor: action nega com SO_CONSULTA e não grava", () => {
  beforeEach(() => vi.clearAllMocks());

  it("moverTarefaAction", async () => {
    const r = await moverTarefaAction("t1", "a_fazer", "em_andamento");
    expect(r).toEqual({ ok: false, error: "so consulta" });
    expect(h.updateTarefaStatus).not.toHaveBeenCalled();
  });
});
