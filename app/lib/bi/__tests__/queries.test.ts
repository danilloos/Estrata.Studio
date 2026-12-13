/**
 * Testes das queries BI (T-102) — mock do client Supabase com gravação dos
 * filtros (padrão fila por tabela de `lib/home/__tests__/queries.test.ts`,
 * estendido com registro de `.eq/.gte/.lt/.is/.in` para validar o filtro
 * conservador de status).
 */

import { describe, it, expect, vi, beforeEach } from "vitest";

type QueryResult = { data?: unknown; error?: unknown };
interface Recorded {
  table: string;
  filters: string[];
}
interface Chain extends QueryResult {
  select: (cols?: unknown) => Chain;
  eq: (col: string, val: unknown) => Chain;
  gte: (col: string, val: unknown) => Chain;
  lt: (col: string, val: unknown) => Chain;
  is: (col: string, val: unknown) => Chain;
  in: (col: string, val: readonly unknown[]) => Chain;
  or: (expr: string) => Chain;
}

let queue: Record<string, QueryResult> = {};
let calls: Recorded[] = [];

function makeChain(rec: Recorded, result: QueryResult): Chain {
  const chain: Chain = {
    data: result.data ?? null,
    error: result.error ?? null,
    select: () => chain,
    eq: (c, v) => {
      rec.filters.push(`eq:${c}=${v}`);
      return chain;
    },
    gte: (c, v) => {
      rec.filters.push(`gte:${c}=${v}`);
      return chain;
    },
    lt: (c, v) => {
      rec.filters.push(`lt:${c}=${v}`);
      return chain;
    },
    is: (c, v) => {
      rec.filters.push(`is:${c}=${v}`);
      return chain;
    },
    in: (c, v) => {
      rec.filters.push(`in:${c}=${v.join(",")}`);
      return chain;
    },
    or: (expr) => {
      rec.filters.push(`or:${expr}`);
      return chain;
    },
  };
  return chain;
}

// T-250 fatia 4a: lotes pelo escopo da obra (antigo da obra + novo das usinas ligadas).
vi.mock("@/lib/lote/escopo", () => ({
  filtroLotesDaObra: async (_s: unknown, o: string) => `obra_id.eq.${o}`,
  volumeNaObra: async (_s: unknown, _o: string, lotes: unknown[]) => lotes,
}));

function buildSupabase() {
  return {
    from: (table: string) => {
      const rec: Recorded = { table, filters: [] };
      calls.push(rec);
      return makeChain(rec, queue[table] ?? { data: null });
    },
  };
}

vi.mock("@/lib/supabase-server", () => ({
  createServerClient: async () => buildSupabase(),
}));

vi.mock("@/lib/logger", () => ({
  logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn() },
}));

import { getProducaoAplicacaoMensal, getRelatorioCapMensal } from "../queries";

const OBRA_ID = "44444444-4444-4444-4444-444444444444";

function chaveMesAtual(): string {
  const hoje = new Date();
  return `${hoje.getFullYear()}-${String(hoje.getMonth() + 1).padStart(2, "0")}`;
}

describe("getProducaoAplicacaoMensal", () => {
  beforeEach(() => {
    queue = {};
    calls = [];
  });

  it("consulta as 2 tabelas com obra, janela de datas e filtro conservador de status", async () => {
    const atual = chaveMesAtual();
    queue = {
      lote_usinagem: { data: [{ data_usinagem: `${atual}-15`, quantidade_usinada_t: 100 }] },
      aplicacao_cbuq: { data: [{ data_aplicacao: `${atual}-16`, quantidade_t: 80 }] },
    };

    const rows = await getProducaoAplicacaoMensal(OBRA_ID, 12);

    const lote = calls.find((c) => c.table === "lote_usinagem");
    const aplic = calls.find((c) => c.table === "aplicacao_cbuq");
    expect(lote?.filters).toContain(`or:obra_id.eq.${OBRA_ID}`);
    expect(lote?.filters).toContain("in:status=valido,bloqueado,liberado");
    expect(aplic?.filters).toContain(`eq:obra_id=${OBRA_ID}`);
    expect(aplic?.filters).toContain("is:excluido_em=null");
    expect(aplic?.filters).toContain("in:status=em_execucao,liberada");
    // Janela gte/lt tem data dinâmica — substring sobre a fila joined.
    expect(lote?.filters.join("|")).toContain("gte:data_usinagem=");
    expect(lote?.filters.join("|")).toContain("lt:data_usinagem=");
    expect(aplic?.filters.join("|")).toContain("gte:data_aplicacao=");
    expect(aplic?.filters.join("|")).toContain("lt:data_aplicacao=");

    expect(rows).toHaveLength(12);
    expect(rows[rows.length - 1]).toMatchObject({ mes: atual, produzidaT: 100, aplicadaT: 80 });
  });

  it("agrega numeric-as-string do Postgrest por bucket mensal", async () => {
    const atual = chaveMesAtual();
    queue = {
      lote_usinagem: { data: [{ data_usinagem: `${atual}-15`, quantidade_usinada_t: "100.5" }] },
      aplicacao_cbuq: { data: [] },
    };

    const rows = await getProducaoAplicacaoMensal(OBRA_ID);
    const bucket = rows.find((r) => r.mes === atual);
    expect(bucket?.produzidaT).toBe(100.5);
    expect(bucket?.aplicadaT).toBe(0);
  });

  it("retorna zero-safe em erro nas duas queries (nunca lança)", async () => {
    queue = {
      lote_usinagem: { data: null, error: { message: "boom" } },
      aplicacao_cbuq: { data: null, error: { message: "boom" } },
    };

    const rows = await getProducaoAplicacaoMensal(OBRA_ID);
    expect(rows).toHaveLength(12);
    expect(rows.every((r) => r.produzidaT === 0 && r.aplicadaT === 0)).toBe(true);
  });
});

describe("getRelatorioCapMensal", () => {
  beforeEach(() => {
    queue = {};
    calls = [];
  });

  it("consulta nota_fiscal + lote_usinagem com obra, janela de datas e filtro conservador de status", async () => {
    const atual = chaveMesAtual();
    queue = {
      nota_fiscal: {
        data: [{ data_nf: `${atual}-05`, quantidade_t: 100, fornecedor: { nome: "Petrobras" } }],
      },
      lote_usinagem: {
        data: [
          {
            data_usinagem: `${atual}-10`,
            quantidade_usinada_t: 200,
            teor_ligante_aferido: 4.5,
            dosagem: { teor_ligante_alvo: 5 },
          },
        ],
      },
    };

    const rows = await getRelatorioCapMensal(OBRA_ID, 12);

    const nfe = calls.find((c) => c.table === "nota_fiscal");
    const lote = calls.find((c) => c.table === "lote_usinagem");
    expect(nfe?.filters).toContain(`eq:obra_id=${OBRA_ID}`);
    expect(lote?.filters).toContain(`or:obra_id.eq.${OBRA_ID}`);
    expect(lote?.filters).toContain("in:status=valido,bloqueado,liberado");
    expect(nfe?.filters.join("|")).toContain("gte:data_nf=");
    expect(lote?.filters.join("|")).toContain("gte:data_usinagem=");

    const bucket = rows.find((r) => r.mes === atual);
    expect(bucket?.recebidoTotalT).toBe(100);
    expect(bucket?.recebidoPorFornecedor).toEqual([{ fornecedorNome: "Petrobras", quantidadeT: 100 }]);
    expect(bucket?.consumidoT).toBeCloseTo(10);
    expect(bucket?.medidoT).toBeCloseTo(9);
  });

  it("retorna zero-safe/null-safe em erro nas duas queries (nunca lança)", async () => {
    queue = {
      nota_fiscal: { data: null, error: { message: "boom" } },
      lote_usinagem: { data: null, error: { message: "boom" } },
    };

    const rows = await getRelatorioCapMensal(OBRA_ID);
    expect(rows).toHaveLength(12);
    expect(rows.every((r) => r.recebidoTotalT === 0 && r.consumidoT === 0 && r.medidoT === null)).toBe(
      true
    );
  });

  it("trata fornecedor/dosagem ausentes (join null) sem lançar", async () => {
    const atual = chaveMesAtual();
    queue = {
      nota_fiscal: { data: [{ data_nf: `${atual}-05`, quantidade_t: 10, fornecedor: null }] },
      lote_usinagem: {
        data: [
          { data_usinagem: `${atual}-05`, quantidade_usinada_t: 50, teor_ligante_aferido: null, dosagem: null },
        ],
      },
    };

    const rows = await getRelatorioCapMensal(OBRA_ID);
    const bucket = rows.find((r) => r.mes === atual);
    expect(bucket?.recebidoPorFornecedor).toEqual([{ fornecedorNome: "Sem fornecedor", quantidadeT: 10 }]);
    expect(bucket?.consumidoT).toBe(0);
    expect(bucket?.medidoT).toBeNull();
  });
});
