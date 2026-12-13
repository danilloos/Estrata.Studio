import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * Mock builder thenable — cada método registra a chamada e retorna o
 * próprio builder; `await` resolve para o `result` configurado. Cobre só
 * o subconjunto usado por `listLotes` (select/eq/order/range).
 */
type QueryResult = { data: unknown; error: unknown; count?: number | null };

function makeBuilder(result: QueryResult) {
  const calls = {
    eq: [] as unknown[][],
    or: [] as unknown[][],
    order: [] as unknown[][],
    range: null as unknown[] | null,
    selectOpts: undefined as unknown,
  };
  const builder = {
    eq: (...args: unknown[]) => {
      calls.eq.push(args);
      return builder;
    },
    or: (...args: unknown[]) => {
      calls.or.push(args);
      return builder;
    },
    order: (...args: unknown[]) => {
      calls.order.push(args);
      return builder;
    },
    range: (...args: unknown[]) => {
      calls.range = args;
      return builder;
    },
    then: (resolve: (v: QueryResult) => void) => resolve(result),
  };
  return { builder, calls };
}

let lastCalls: ReturnType<typeof makeBuilder>["calls"];
let queryResult: QueryResult;
let selectOptsSeen: unknown;

const supabaseMock = {
  from: (_table: string) => ({
    select: (_cols: string, opts?: unknown) => {
      selectOptsSeen = opts;
      const { builder, calls } = makeBuilder(queryResult);
      lastCalls = calls;
      return builder;
    },
  }),
};

vi.mock("@/lib/supabase-server", () => ({
  createServerClient: async () => supabaseMock,
}));
vi.mock("@/lib/auth", () => ({ requireUser: vi.fn() }));
// T-250 fatia 3: o escopo (lote antigo da obra + lote novo das usinas ligadas) é testado em escopo.test.ts.
vi.mock("../escopo", () => ({
  filtroLotesDaObra: async (_s: unknown, obraId: string) => `obra_id.eq.${obraId},and(obra_id.is.null,usina_id.in.(u-1))`,
}));

import { listLotes, getUsinagemKpis } from "../queries";

const OBRA_ID = "obra-1";
const LOTE_ROW = {
  id: "l1",
  ticket: "045820",
  data_usinagem: "2026-08-01",
  quantidade_usinada_t: 10,
  status: "valido",
  teor_ligante_aferido: null,
  teor_rap_aferido: null,
  dosagem_id: "d1",
  dosagem: { numero: "PD-001", tipo_ligante: "CAP 50/70", teor_ligante_alvo: 5 },
  nfe_id: null,
  nf: null,
  pilha_id: null,
  pilha: null,
  observacao: null,
  criado_em: "2026-08-01T00:00:00Z",
};

beforeEach(() => {
  queryResult = { data: [LOTE_ROW], error: null, count: 1 };
  selectOptsSeen = undefined;
});

describe("listLotes", () => {
  it("sem page: não chama .range() (busca tudo — lib/pendencia depende disso)", async () => {
    const result = await listLotes(OBRA_ID);
    expect(lastCalls.range).toBeNull();
    expect(result.rows).toHaveLength(1);
    expect(result.total).toBe(1);
  });

  it("com page: chama .range() com from/to corretos (page size 50)", async () => {
    await listLotes(OBRA_ID, { page: 2 });
    expect(lastCalls.range).toEqual([50, 99]);
  });

  it("page=1: range começa em 0", async () => {
    await listLotes(OBRA_ID, { page: 1 });
    expect(lastCalls.range).toEqual([0, 49]);
  });

  it("T-250.3: filtra pelo escopo da obra (lotes antigos + lotes novos das usinas ligadas), não só por obra_id", async () => {
    await listLotes(OBRA_ID);
    expect(lastCalls.or).toContainEqual([`obra_id.eq.${OBRA_ID},and(obra_id.is.null,usina_id.in.(u-1))`]);
    expect(lastCalls.eq.filter((c) => c[0] === "obra_id")).toHaveLength(0);
  });

  it("T-250.3: lote novo traz código, usina e selo aberto/fechado separado do status de qualidade", async () => {
    queryResult = {
      data: [
        { ...LOTE_ROW, id: "n1", ticket: "USI03-20261130-001", codigo: "USI03-20261130-001", usina: "Usina Central", fechado_em: null, obra_id: null },
        { ...LOTE_ROW, id: "n2", codigo: "USI03-20261129-001", usina: "Usina Central", fechado_em: "2026-11-29T20:00:00Z", obra_id: null },
        { ...LOTE_ROW, id: "a1", codigo: null, usina: null, fechado_em: null, obra_id: "obra-1" },
      ],
      error: null,
      count: 3,
    };
    const { rows } = await listLotes(OBRA_ID);
    expect(rows[0]).toMatchObject({ codigo: "USI03-20261130-001", usina: "Usina Central", ciclo: "aberto" });
    expect(rows[1]).toMatchObject({ ciclo: "fechado" });
    expect(rows[2]).toMatchObject({ codigo: null, ciclo: null });
  });

  it("status filtra via .eq('status', ...)", async () => {
    await listLotes(OBRA_ID, { status: "bloqueado" });
    expect(lastCalls.eq).toContainEqual(["status", "bloqueado"]);
  });

  it("sem status: não filtra por status", async () => {
    await listLotes(OBRA_ID);
    const statusCalls = lastCalls.eq.filter((c) => c[0] === "status");
    expect(statusCalls).toHaveLength(0);
  });

  it("sempre pede count exact (para a UI de paginação)", async () => {
    await listLotes(OBRA_ID);
    expect(selectOptsSeen).toEqual({ count: "exact" });
  });

  it("erro retorna {rows:[], total:0}, não lança", async () => {
    queryResult = { data: null, error: { message: "boom" }, count: null };
    const result = await listLotes(OBRA_ID, { page: 1 });
    expect(result).toEqual({ rows: [], total: 0 });
  });

  it("normaliza joins (dosagem/nf/pilha) na row retornada", async () => {
    const result = await listLotes(OBRA_ID);
    expect(result.rows[0].dosagem_numero).toBe("PD-001");
    expect(result.rows[0].tipo_ligante).toBe("CAP 50/70");
  });
});

// --- getUsinagemKpis (T-108) ------------------------------------------------

describe("getUsinagemKpis", () => {
  it("mapeia rows do supabase para UsinagemKpiRow e delega ao cálculo puro", async () => {
    queryResult = {
      data: [
        { status: "bloqueado", teor_ligante_aferido: 5.5, dosagem: { teor_ligante_alvo: 5.0 } },
        { status: "valido", teor_ligante_aferido: null, dosagem: null },
        { status: "rascunho", teor_ligante_aferido: null, dosagem: null },
      ],
      error: null,
    };
    const kpis = await getUsinagemKpis(OBRA_ID);
    expect(kpis.lotesAvaliados).toBe(2); // exclui rascunho
    expect(kpis.lotesReprovados).toBe(1);
    expect(kpis.taxaReprovacaoPercent).toBe(50);
    expect(kpis.lotesComTeor).toBe(1);
    expect(kpis.desvioMedioTeorPP).toBe(0.5);
  });

  it("status inválido/desconhecido do DB cai em 'rascunho' (fail-safe, fora do denominador)", async () => {
    queryResult = {
      data: [{ status: "algo_estranho", teor_ligante_aferido: null, dosagem: null }],
      error: null,
    };
    const kpis = await getUsinagemKpis(OBRA_ID);
    expect(kpis.lotesAvaliados).toBe(0);
  });

  it("erro de comunicação retorna KPIs zerados, não lança", async () => {
    queryResult = { data: null, error: { message: "boom" } };
    const kpis = await getUsinagemKpis(OBRA_ID);
    expect(kpis).toEqual({
      lotesAvaliados: 0,
      lotesReprovados: 0,
      taxaReprovacaoPercent: null,
      lotesComTeor: 0,
      desvioMedioTeorPP: null,
    });
  });

  it("T-250.4a: filtra pelo escopo da obra (inclui o lote novo das usinas ligadas)", async () => {
    queryResult = { data: [], error: null };
    await getUsinagemKpis(OBRA_ID);
    expect(lastCalls.or).toContainEqual([`obra_id.eq.${OBRA_ID},and(obra_id.is.null,usina_id.in.(u-1))`]);
    expect(lastCalls.eq.filter((c) => c[0] === "obra_id")).toHaveLength(0);
  });
});
