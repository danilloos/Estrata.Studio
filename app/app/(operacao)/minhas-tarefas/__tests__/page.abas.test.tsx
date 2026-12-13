import { describe, it, expect, vi, beforeEach } from "vitest";
import type { ReactNode } from "react";

const listMinhasTarefas = vi.fn(async () => []);
const listTarefasObra = vi.fn(async () => []);
const listMembrosObra = vi.fn(async () => []);
const listPendencias = vi.fn(async () => ({ rows: [], counts: {} }));

vi.mock("@/lib/auth", () => ({ getActiveObraContext: async () => ({ obraId: "o1" }) }));
vi.mock("@/lib/tarefa/queries", () => ({
  listMinhasTarefas: () => listMinhasTarefas(),
  listTarefasObra: () => listTarefasObra(),
  listMembrosObra: () => listMembrosObra(),
}));
vi.mock("@/lib/pendencia/queries", () => ({ listPendencias: () => listPendencias() }));
vi.mock("../TarefasKanban", () => ({ TarefasKanban: () => null }));
vi.mock("../TarefasAbas", () => ({ TarefasAbas: () => null }));
vi.mock("../actions", () => ({ carregarDetalheTarefaAction: vi.fn(), moverTarefaAction: vi.fn() }));
vi.mock("../../pendencias/PendenciasListagem", () => ({ PendenciasListagem: () => null }));

import MinhasTarefasPage from "../page";
import { TarefasAbas } from "../TarefasAbas";
import { TarefasKanban } from "../TarefasKanban";
import { PendenciasListagem } from "../../pendencias/PendenciasListagem";

/** Procura, na árvore de elementos, um elemento do tipo dado (devolve suas props). */
function achar(no: ReactNode, tipo: unknown): Record<string, unknown> | null {
  if (!no || typeof no !== "object") return null;
  if (Array.isArray(no)) {
    for (const f of no) {
      const r = achar(f, tipo);
      if (r) return r;
    }
    return null;
  }
  const el = no as { type?: unknown; props?: Record<string, unknown> };
  if (el.type === tipo) return el.props ?? {};
  return achar(el.props?.children as ReactNode, tipo);
}

const chamar = (sp: Record<string, string>) => MinhasTarefasPage({ searchParams: Promise.resolve(sp) });

describe("/minhas-tarefas — abas (T-275 M2)", () => {
  beforeEach(() => vi.clearAllMocks());

  it("sem ?aba, abre em Minhas: carrega tarefas e NÃO carrega pendências", async () => {
    const tree = await chamar({});
    expect(achar(tree, TarefasAbas)?.aba).toBe("minhas");
    expect(achar(tree, TarefasKanban)).not.toBeNull();
    expect(achar(tree, PendenciasListagem)).toBeNull();
    expect(listMinhasTarefas).toHaveBeenCalled();
    expect(listPendencias).not.toHaveBeenCalled();
  });

  it("?aba=pendencias: carrega pendências e NÃO carrega tarefas", async () => {
    const tree = await chamar({ aba: "pendencias" });
    expect(achar(tree, TarefasAbas)?.aba).toBe("pendencias");
    expect(achar(tree, PendenciasListagem)).not.toBeNull();
    expect(achar(tree, TarefasKanban)).toBeNull();
    expect(listPendencias).toHaveBeenCalled();
    expect(listMinhasTarefas).not.toHaveBeenCalled();
    expect(listMembrosObra).not.toHaveBeenCalled();
  });

  it("?aba desconhecida cai em Minhas", async () => {
    const tree = await chamar({ aba: "xyz" });
    expect(achar(tree, TarefasAbas)?.aba).toBe("minhas");
    expect(listPendencias).not.toHaveBeenCalled();
  });
});
