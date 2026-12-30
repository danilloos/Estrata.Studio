import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * Leitura das fichas da média do lote "como dono" (só para a etiqueta de situação do fiscal da usina).
 * A conexão do dono não passa pela RLS: a trava é a obra e o lote pedidos, mais os mesmos filtros de sempre.
 */
type QueryResult = { data: unknown; error: unknown };
let result: QueryResult;
const calls: { cliente: string; table: string; eq: unknown[][] } = { cliente: "", table: "", eq: [] };

const builder: Record<string, unknown> = {
  eq: (...a: unknown[]) => (calls.eq.push(a), builder),
  in: () => builder,
  is: () => builder,
  order: () => builder,
  then: (resolve: (v: QueryResult) => void) => resolve(result),
};
const cliente = (nome: string) => ({
  from: (table: string) => {
    calls.cliente = nome;
    calls.table = table;
    return { select: () => builder };
  },
});

vi.mock("@/lib/supabase-server", () => ({ createServerClient: async () => cliente("usuario") }));
vi.mock("@/lib/supabase-admin", () => ({ createAdminClient: () => cliente("dono") }));
vi.mock("@/lib/auth", () => ({ requireUser: vi.fn() }));

import { listFichasMediaDoLote } from "../detalhe/queries";

beforeEach(() => {
  calls.cliente = "";
  calls.eq = [];
  result = {
    data: [{ id: "f1", codigo_exibicao: "FE20-001", fe_code: "FE20", status: "validado", data_coleta: "2026-11-10", resultado_calc: { tl_delta_projeto: 0.12 } }],
    error: null,
  };
});

describe("listFichasMediaDoLote — modo dono", () => {
  it("sem opção: lê com a conexão do usuário (RLS)", async () => {
    await listFichasMediaDoLote("lote-1");
    expect(calls.cliente).toBe("usuario");
  });

  it("comoDono: lê com a conexão do dono, travado no lote e na obra", async () => {
    const r = await listFichasMediaDoLote("lote-1", { comoDono: { obraId: "obra-1" } });
    expect(calls.cliente).toBe("dono");
    expect(calls.table).toBe("ficha_en_saio");
    expect(calls.eq).toContainEqual(["lote_usinagem_id", "lote-1"]);
    expect(calls.eq).toContainEqual(["obra_id", "obra-1"]);
    expect(r.teor).toHaveLength(1);
  });
});
