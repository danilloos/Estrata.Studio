import { describe, it, expect, vi, beforeEach } from "vitest";

let obraListResult: { data: unknown; error: unknown } = { data: [], error: null };
let obraSingleResult: { data: unknown; error: unknown } = { data: null, error: null };
let projetoListResult: { data: unknown; error: unknown } = { data: [], error: null };

vi.mock("@/lib/supabase-server", () => ({
  createServerClient: () =>
    Promise.resolve({
      from: (table: string) => {
        if (table === "obra") {
          return {
            select: () => ({
              order: () => Promise.resolve(obraListResult),
              eq: () => ({ maybeSingle: () => Promise.resolve(obraSingleResult) }),
            }),
          };
        }
        if (table === "projeto") {
          return { select: () => ({ order: () => Promise.resolve(projetoListResult) }) };
        }
        throw new Error(`tabela inesperada: ${table}`);
      },
    }),
}));

vi.mock("@/lib/logger", () => ({
  logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() },
}));

import { listObras, getObraById, listProjetosOptions } from "../queries";

describe("listObras", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("mapeia o nome do projeto relacionado", async () => {
    obraListResult = {
      data: [
        { id: "o1", nome: "Obra 1", codigo: "OB1", status: "ativo", criado_em: "2026-08-01", projeto_id: "p1", projeto: { nome: "Rodovia X" } },
      ],
      error: null,
    };
    const rows = await listObras();
    expect(rows).toEqual([
      // T-166: obra sem lote mapeia o vínculo como null explícito.
      // 0198: a obra sem contrato mapeia `contrato` como null explícito (mudança de propósito da fatia).
      { id: "o1", nome: "Obra 1", codigo: "OB1", status: "ativo", criado_em: "2026-08-01", projeto_id: "p1", projeto_nome: "Rodovia X", lote_concessao_id: null, lote_codigo: null, nome_automatico: false, nome_base: null, tipo_catalogo: null, lado_pista_nova: null, contrato: null, tipo_detalhe: null },
    ]);
  });

  it("T-166 mapeia o código do lote embutido", async () => {
    obraListResult = {
      data: [
        { id: "o1", nome: "Obra 1", codigo: "OB1", status: "ativo", criado_em: "2026-08-01", projeto_id: "p1", lote_concessao_id: "l1", projeto: { nome: "Rodovia X" }, lote: { codigo: "L001" } },
      ],
      error: null,
    };
    const rows = await listObras();
    expect(rows[0].lote_concessao_id).toBe("l1");
    expect(rows[0].lote_codigo).toBe("L001");
  });

  it("usa travessão quando o projeto relacionado é nulo", async () => {
    obraListResult = {
      data: [{ id: "o1", nome: "Obra 1", codigo: null, status: "ativo", criado_em: "2026-08-01", projeto_id: "p1", projeto: null }],
      error: null,
    };
    const rows = await listObras();
    expect(rows[0].projeto_nome).toBe("—");
  });

  it("retorna lista vazia em erro", async () => {
    obraListResult = { data: null, error: { message: "boom" } };
    const rows = await listObras();
    expect(rows).toEqual([]);
  });
});

describe("getObraById", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("retorna null quando não encontrada", async () => {
    obraSingleResult = { data: null, error: null };
    const row = await getObraById("inexistente");
    expect(row).toBeNull();
  });

  it("mapeia a obra encontrada", async () => {
    obraSingleResult = {
      data: { id: "o1", nome: "Obra 1", codigo: "OB1", status: "pausado", criado_em: "2026-08-01", projeto_id: "p1", projeto: { nome: "Rodovia X" } },
      error: null,
    };
    const row = await getObraById("o1");
    expect(row).toEqual({ id: "o1", nome: "Obra 1", codigo: "OB1", status: "pausado", criado_em: "2026-08-01", projeto_id: "p1", projeto_nome: "Rodovia X", lote_concessao_id: null, lote_codigo: null, nome_automatico: false, nome_base: null, tipo_catalogo: null, lado_pista_nova: null, contrato: null, tipo_detalhe: null });
  });
});

describe("T-208 getObraById — nome automático e faixas", () => {
  it("expõe nome_automatico e se a obra tem faixa (embed obra_faixa)", async () => {
    obraSingleResult = {
      data: { id: "o1", nome: "Z01", codigo: null, status: "ativo", criado_em: "2026-08-01", projeto_id: "p1", nome_automatico: true, projeto: { nome: "X" }, obra_faixa: [{ id: "f1" }] },
      error: null,
    };
    expect(await getObraById("o1")).toMatchObject({ nome_automatico: true, tem_faixa: true });
    obraSingleResult = { data: { ...(obraSingleResult.data as object), obra_faixa: [] }, error: null };
    expect(await getObraById("o1")).toMatchObject({ tem_faixa: false });
  });
});

describe("listProjetosOptions", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("retorna as opções de projeto", async () => {
    projetoListResult = { data: [{ id: "p1", nome: "Rodovia X" }], error: null };
    const rows = await listProjetosOptions();
    expect(rows).toEqual([{ id: "p1", nome: "Rodovia X" }]);
  });

  it("retorna lista vazia em erro", async () => {
    projetoListResult = { data: null, error: { message: "boom" } };
    const rows = await listProjetosOptions();
    expect(rows).toEqual([]);
  });
});
