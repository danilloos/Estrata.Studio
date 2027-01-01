import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ tabelas: {} as Record<string, { data: unknown; error: unknown }>, insert: vi.fn() }));
vi.mock("@/lib/auth", () => ({ requireUser: vi.fn().mockResolvedValue({ id: "u-1" }) }));
vi.mock("@/lib/tenant", () => ({ resolveTenantId: vi.fn().mockResolvedValue("t-1") }));
vi.mock("@/lib/supabase-server", () => ({
  createServerClient: async () => ({
    from: (tabela: string) => {
      const cadeia: Record<string, unknown> = { ...h.tabelas[tabela], insert: h.insert };
      for (const m of ["select", "eq", "order"]) cadeia[m] = () => cadeia;
      return cadeia;
    },
  }),
}));

import { createDensidadeObra, listDensidades } from "../queries";

beforeEach(() => {
  h.insert.mockReset().mockResolvedValue({ error: null });
  h.tabelas = {
    material_petreo_padrao: {
      data: [{ id: "m1", codigo: "RECICLADO-RAP", nome: "Fresado", categoria: "reciclado_rap", densidade_referencia: [{ estado: "solto", valor_t_m3: "1.500", minimo_t_m3: null, maximo_t_m3: "1.600", fonte: null, fonte_url: null, observacao: null }] }],
      error: null,
    },
    densidade_obra: { data: [{ id: "d1", material_id: "m1", estado: "solto", valor_t_m3: "1.620", data: "2026-12-30", metodo: "x", observacao: null, criado_por: "u-1", cancelado_em: null, cancelamento_motivo: null }], error: null },
  };
});

describe("listDensidades", () => {
  it("junta a literatura e as medições no material, em número", async () => {
    const [m] = await listDensidades("obra-1");
    expect(m.referencias[0]).toMatchObject({ valor: 1.5, minimo: null, maximo: 1.6 });
    expect(m.medidas[0]).toMatchObject({ id: "d1", valor: 1.62 });
  });

  it("erro de leitura sobe: 'sem medição' seria mentira", async () => {
    h.tabelas.densidade_obra = { data: null, error: { message: "boom" } };
    await expect(listDensidades("obra-1")).rejects.toThrow("Não foi possível ler as densidades");
  });
});

describe("createDensidadeObra", () => {
  const v = { material_id: "m1", estado: "solto" as const, valor_t_m3: 1.62, data: "2026-12-30", metodo: "x", observacao: "" };
  it("grava cliente, obra e autor; observação vazia vira nulo", async () => {
    expect(await createDensidadeObra("obra-1", v)).toEqual({});
    expect(h.insert).toHaveBeenCalledWith(expect.objectContaining({ tenant_id: "t-1", obra_id: "obra-1", criado_por: "u-1", observacao: null }));
  });
  it("recusa do banco vira frase", async () => {
    h.insert.mockResolvedValue({ error: { code: "42501", message: "x" } });
    expect((await createDensidadeObra("obra-1", v)).error).toContain("gestor da obra");
  });
});
