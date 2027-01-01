import { beforeEach, describe, expect, it, vi } from "vitest";

/** Gravação que o banco ignora (política de acesso devolve zero linha) ou tipo de ensaio que falha: a tela não diz "salvo". */
const h = vi.hoisted(() => ({ tabelas: {} as Record<string, { data?: unknown; error?: unknown }> }));
vi.mock("@/lib/supabase-server", () => ({
  createServerClient: async () => ({
    from: (tabela: string) => {
      const r = { data: null, error: null, ...h.tabelas[tabela] };
      const elo: Record<string, unknown> = { then: (ok: (v: unknown) => unknown) => Promise.resolve(r).then(ok) };
      for (const m of ["insert", "update", "delete", "eq", "select", "single"]) elo[m] = () => elo;
      return elo;
    },
  }),
}));
vi.mock("@/lib/auth", () => ({ requireUser: async () => ({ id: "u1" }) }));
vi.mock("@/lib/tenant", () => ({ resolveTenantId: async () => "t1" }));

import { createEquipamento, updateEquipamento } from "@/lib/equipamento/queries";
import { createLaboratorio, updateLaboratorio } from "@/lib/laboratorio/queries";
import { updateJazida } from "@/lib/jazida/queries";

const VALORES = { descricao: "Balança", nome: "Lab", ativo: true, tipos_ensaio: ["teor_de_ligante"] } as never;
const FALHA = { message: "boom" };

describe.each([
  ["equipamento", "equipamento_tipo_ensaio", createEquipamento, updateEquipamento],
  ["laboratorio", "laboratorio_tipo_ensaio", createLaboratorio, updateLaboratorio],
] as const)("%s", (tabela, vinculo, criar, atualizar) => {
  beforeEach(() => { h.tabelas = { [tabela]: { data: [{ id: "x1" }] } }; });

  it("editar: grava, e recusa quando nenhuma linha mudou", async () => {
    expect(await atualizar("x1", VALORES)).toEqual({ ok: true });
    h.tabelas[tabela] = { data: [] };
    expect(await atualizar("x1", VALORES)).toEqual({ ok: false, error: expect.stringContaining("Acesso negado") });
  });

  it("tipos de ensaio que não gravam aparecem como erro", async () => {
    h.tabelas[vinculo] = { error: FALHA };
    expect(await atualizar("x1", VALORES)).toEqual({ ok: false, error: expect.stringContaining("os tipos de ensaio não") });
    h.tabelas[tabela] = { data: { id: "x1" } };
    expect(await criar(VALORES)).toEqual({ id: "x1", error: expect.stringContaining("os tipos de ensaio não") });
  });
});

describe("jazida", () => {
  it("editar: recusa quando nenhuma linha mudou", async () => {
    h.tabelas = { jazida: { data: [{ id: "j1" }] } };
    expect(await updateJazida("j1", {} as never, null)).toEqual({ ok: true });
    h.tabelas = { jazida: { data: [] } };
    expect(await updateJazida("j1", {} as never, null)).toEqual({ ok: false, error: expect.stringContaining("Acesso negado") });
  });
});
