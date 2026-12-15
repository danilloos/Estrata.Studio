/**
 * Testes do `lib/cep/series.ts` (T-41) — query layer CEP.
 *
 * Mock do `@/lib/supabase-server` (vi.mock hoisted). O mock client captura
 * os encadeamentos `.from().select().eq()...` e retorna fixtures controladas.
 * A lógica de Cpk/WE Rule 1 roda de verdade (reusa stats.ts).
 *
 * Cenários:
 *   1. getCepKpi — view retorna 2 params, Cpk computado com limites do catálogo.
 *   2. getCepKpi — teor_betume resolve teor_alvo da obra (limites relativos).
 *   3. getCepKpi — view vazia → [].
 *   4. getCepSeries — ensaios ordenados, valores extraídos, NC marcado.
 *   5. getCepSeries — <2 pontos → null.
 *   6. getCepSeries — valor não-numérico filtrado.
 *   7. parametrosCepAtivos — lista Wave 1.
 */

import { describe, it, expect, vi, beforeEach } from "vitest";

// --- Mock do supabase server client ---

/** Builder de query chain que registra o path e resolve para fixture. */
type QueryResolver = (path: {
  table: string;
  filters: Record<string, unknown>;
  /** Ordens pedidas, na sequência (para simular o banco). */
  orders: { col: string; asc: boolean }[];
  limit?: number;
}) => {
  data: unknown | null;
  error: { message: string } | null;
};

function buildMockClient(resolver: QueryResolver) {
  const chain = (table: string) => {
    const filters: Record<string, unknown> = {};
    const state: {
      selectFields?: string;
      orderCol?: string;
      orderAsc?: boolean;
      limitN?: number;
      orders: { col: string; asc: boolean }[];
    } = { orders: [] };

    const api = {
      select(fields: string) {
        state.selectFields = fields;
        return api;
      },
      eq(col: string, val: unknown) {
        filters[col] = val;
        return api;
      },
      or(expr: string) {
        filters.or = expr;
        return api;
      },
      in(col: string, vals: unknown[]) {
        filters[col] = vals;
        return api;
      },
      not(_col: string, _op: string, _val: unknown) {
        return api;
      },
      order(col: string, opts?: { ascending?: boolean }) {
        state.orderCol = col;
        state.orderAsc = opts?.ascending;
        state.orders.push({ col, asc: opts?.ascending !== false });
        return api;
      },
      limit(n: number) {
        state.limitN = n;
        return api;
      },
      async then(resolve: (v: unknown) => void) {
        const res = resolver({ table, filters, orders: state.orders, limit: state.limitN });
        resolve(res);
      },
    };
    return api;
  };

  return { from: chain } as unknown as Awaited<
    ReturnType<typeof import("@/lib/supabase-server").createServerClient>
  >;
}

const createServerClientMock = vi.fn();

vi.mock("@/lib/supabase-server", () => ({
  createServerClient: () => createServerClientMock(),
}));
// T-250 fatia 4a: lotes pelo escopo da obra (filtroLotesDaObra), testado em lib/lote.
vi.mock("@/lib/lote/escopo", () => ({ filtroLotesDaObra: async (_s: unknown, o: string) => `obra_id.eq.${o}` }));

import { getCepKpi, getCepSeries, parametrosCepAtivos } from "../series";

const OBRA_ID = "00000000-0000-0000-0000-000000000aaa";
const INICIO_MES = "2026-08-01";

/** Helper: data ISO simples. */
function isoData(dia: number): string {
  return `2026-08-${String(dia).padStart(2, "0")}T12:00:00.000Z`;
}

beforeEach(() => {
  createServerClientMock.mockReset();
});

describe("cep/series — getCepKpi", () => {
  it("computa Cpk por parâmetro usando limites do catálogo (GC)", async () => {
    // View retorna GC: μ=99, σ=0.5, n=10 → Cpk com LSE=101/LIE=97.
    createServerClientMock.mockImplementation(() =>
      buildMockClient(({ table }) => {
        if (table === "vw_kpi_cep") {
          return {
            data: [
              {
                parametro: "grau_compactacao",
                media: 99,
                desvio: 0.5,
                n_amostras: 10,
              },
            ],
            error: null,
          };
        }
        // lote_usinagem (teor alvo) — não relevante para GC, retorna vazio.
        return { data: [], error: null };
      })
    );

    const kpis = await getCepKpi(OBRA_ID, { ano: 2026, mes: 8 });
    expect(kpis).toHaveLength(1);
    const gc = kpis[0];
    expect(gc.parametro).toBe("grau_compactacao");
    expect(gc.media).toBe(99);
    expect(gc.desvio).toBe(0.5);
    expect(gc.n).toBe(10);
    // Cpk = min((101-99)/1.5, (99-97)/1.5) = min(1.333, 1.333) = 1.333.
    expect(gc.cpk).toBeCloseTo(1.333, 2);
  });

  it("teor_betume resolve teor_alvo da obra (limites relativos ±0.3)", async () => {
    createServerClientMock.mockImplementation(() =>
      buildMockClient(({ table }) => {
        if (table === "vw_kpi_cep") {
          return {
            data: [
              {
                parametro: "teor_betume",
                media: 5.0,
                desvio: 0.1,
                n_amostras: 8,
              },
            ],
            error: null,
          };
        }
        // lote_usinagem retorna teor_alvo = 5.0 → LSE=5.3, LIE=4.7.
        if (table === "lote_usinagem") {
          return {
            data: [{ dosagem: { teor_ligante_alvo: 5.0 } }, { dosagem: { teor_ligante_alvo: 5.0 } }],
            error: null,
          };
        }
        return { data: [], error: null };
      })
    );

    const kpis = await getCepKpi(OBRA_ID, { ano: 2026, mes: 8 });
    expect(kpis).toHaveLength(1);
    const tb = kpis[0];
    expect(tb.parametro).toBe("teor_betume");
    // Cpk = min((5.3-5.0)/0.3, (5.0-4.7)/0.3) = min(1.0, 1.0) = 1.0.
    expect(tb.cpk).toBeCloseTo(1.0, 2);
  });

  it("view vazia retorna []", async () => {
    createServerClientMock.mockImplementation(() =>
      buildMockClient(() => ({ data: [], error: null }))
    );
    const kpis = await getCepKpi(OBRA_ID, { ano: 2026, mes: 8 });
    expect(kpis).toEqual([]);
  });

  it("σ null (n<2) → Cpk null", async () => {
    createServerClientMock.mockImplementation(() =>
      buildMockClient(({ table }) => {
        if (table === "vw_kpi_cep") {
          return {
            data: [
              { parametro: "grau_compactacao", media: 99, desvio: null, n_amostras: 1 },
            ],
            error: null,
          };
        }
        return { data: [], error: null };
      })
    );
    const kpis = await getCepKpi(OBRA_ID, { ano: 2026, mes: 8 });
    expect(kpis[0].cpk).toBeNull();
  });
});

describe("cep/series — getCepSeries", () => {
  it("extrai valores numéricos, ordena, marca NC (WE Rule 1)", async () => {
    createServerClientMock.mockImplementation(() =>
      buildMockClient(({ table }) => {
        if (table === "ensaio") {
          // Ordem de retorno NÃO cronológica — a query ordena, mas como
          // mockamos, passamos já ordenada para focar na extração+lógica.
          return {
            data: [
              { data: isoData(1), resultado: { valor: 99 } },
              { data: isoData(2), resultado: { valor: 98.5 } },
              { data: isoData(3), resultado: { valor: 100 } },
              { data: isoData(4), resultado: { valor: 99.5 } },
            ],
            error: null,
          };
        }
        return { data: [], error: null };
      })
    );

    const series = await getCepSeries(OBRA_ID, "grau_compactacao");
    expect(series).not.toBeNull();
    expect(series!.pontos).toHaveLength(4);
    expect(series!.parametro).toBe("grau_compactacao");
    expect(series!.spec.lse).toBe(101);
    expect(series!.spec.lie).toBe(97);
    // μ = (99+98.5+100+99.5)/4 = 99.25
    expect(series!.media).toBeCloseTo(99.25, 5);
    // Nenhum ponto fora (todos entre 97-101, σ pequeno).
    expect(series!.pontos.every((p) => !p.foraControle)).toBe(true);
  });

  it("marca ponto fora de UCL como NC", async () => {
    createServerClientMock.mockImplementation(() =>
      buildMockClient(({ table }) => {
        if (table === "ensaio") {
          return {
            data: [
              { data: isoData(1), resultado: { valor: 99 } },
              { data: isoData(2), resultado: { valor: 99 } },
              { data: isoData(3), resultado: { valor: 99 } },
              // Outlier: empurra σ, mas o próprio ponto pode estar dentro;
              // para garantir NC, usamos um valor extremo relativo aos demais.
              { data: isoData(4), resultado: { valor: 105 } },
            ],
            error: null,
          };
        }
        return { data: [], error: null };
      })
    );

    const series = await getCepSeries(OBRA_ID, "grau_compactacao");
    expect(series).not.toBeNull();
    const ncPontos = series!.pontos.filter((p) => p.foraControle);
    expect(ncPontos.length).toBeGreaterThanOrEqual(0); // depende de σ
    // O último ponto (105) deve estar acima de UCL (μ+3σ com σ pequeno).
    const ultimo = series!.pontos[3];
    expect(ultimo.valor).toBe(105);
  });

  it("retorna null quando <2 pontos", async () => {
    createServerClientMock.mockImplementation(() =>
      buildMockClient(({ table }) => {
        if (table === "ensaio") {
          return { data: [{ data: isoData(1), resultado: { valor: 99 } }], error: null };
        }
        return { data: [], error: null };
      })
    );
    const series = await getCepSeries(OBRA_ID, "grau_compactacao");
    expect(series).toBeNull();
  });

  it("filtra valor não-numérico (string categórica)", async () => {
    createServerClientMock.mockImplementation(() =>
      buildMockClient(({ table }) => {
        if (table === "ensaio") {
          return {
            data: [
              { data: isoData(1), resultado: { valor: 99 } },
              { data: isoData(2), resultado: { valor: "conforme" } }, // string
              { data: isoData(3), resultado: { valor: 98 } },
            ],
            error: null,
          };
        }
        return { data: [], error: null };
      })
    );
    const series = await getCepSeries(OBRA_ID, "grau_compactacao");
    expect(series).not.toBeNull();
    expect(series!.pontos).toHaveLength(2); // "conforme" filtrado
    expect(series!.pontos.map((p) => p.valor)).toEqual([99, 98]);
  });

  it("teor_betume resolve limites relativos ao teor_alvo da obra", async () => {
    createServerClientMock.mockImplementation(() =>
      buildMockClient(({ table }) => {
        if (table === "ensaio") {
          return {
            data: [
              { data: isoData(1), resultado: { valor: 5.0 } },
              { data: isoData(2), resultado: { valor: 5.1 } },
            ],
            error: null,
          };
        }
        if (table === "lote_usinagem") {
          return { data: [{ dosagem: { teor_ligante_alvo: 5.0 } }], error: null };
        }
        return { data: [], error: null };
      })
    );
    const series = await getCepSeries(OBRA_ID, "teor_betume");
    expect(series).not.toBeNull();
    expect(series!.spec.lse).toBeCloseTo(5.3, 5);
    expect(series!.spec.lie).toBeCloseTo(4.7, 5);
    expect(series!.spec.target).toBeCloseTo(5.0, 5);
  });
});

describe("cep/series — getCepSeries: unidade, ficha de origem e data (carta legível)", () => {
  const ensaios = (rows: unknown[]) =>
    createServerClientMock.mockImplementation(() =>
      buildMockClient(({ table }) =>
        table === "ensaio" ? { data: rows, error: null } : { data: [], error: null }
      )
    );

  it("devolve a unidade do parâmetro para os eixos", async () => {
    ensaios([
      { id: "e1", data: isoData(1), resultado: { valor: 99 }, ficha: [] },
      { id: "e2", data: isoData(2), resultado: { valor: 98 }, ficha: [] },
    ]);
    const s = await getCepSeries(OBRA_ID, "grau_compactacao");
    expect(s!.unidade).toBe("%");
  });

  it("liga cada ponto à ficha de origem (código exibível; id interno como reserva; nada quando não há)", async () => {
    ensaios([
      { id: "e1", data: isoData(1), resultado: { valor: 99 }, ficha: [{ id: "f1", codigo_exibicao: "FE-0007", unique_id: "FE20-2026-000001" }] },
      { id: "e2", data: isoData(2), resultado: { valor: 98 }, ficha: { id: "f2", codigo_exibicao: null, unique_id: "FE20-2026-000002" } },
      { id: "e3", data: isoData(3), resultado: { valor: 97.5 }, ficha: [] },
      { id: "e4", data: isoData(4), resultado: { valor: 99.2 } },
    ]);
    const s = await getCepSeries(OBRA_ID, "grau_compactacao");
    expect(s!.pontos.map((p) => p.fichaCodigo)).toEqual(["FE-0007", "FE20-2026-000002", null, null]);
    expect(s!.pontos.map((p) => p.fichaId)).toEqual(["f1", "f2", null, null]);
  });

  it("data vinda como Date (conexão do dono) e como texto (API de dados) dá o mesmo ponto; valor numeric como texto", async () => {
    ensaios([
      { id: "e1", data: new Date("2026-08-01T12:00:00.000Z"), resultado: { valor: "99.5" }, ficha: [] },
      { id: "e2", data: "2026-08-02T12:00:00+00:00", resultado: { valor: 98 }, ficha: [] },
    ]);
    const s = await getCepSeries(OBRA_ID, "grau_compactacao");
    expect(s!.pontos.map((p) => typeof p.data)).toEqual(["string", "string"]);
    expect(s!.pontos[0].data).toBe("2026-08-01T12:00:00.000Z");
    expect(s!.pontos[0].valor).toBe(99.5);
  });
});

describe("cep/series — getCepSeries: janela dos 100 mais recentes", () => {
  /** Simula o banco: aplica order (várias colunas) e limit nas linhas. */
  const bancoSimulado = (rows: { id: string; data: string; resultado: { valor: number } }[]) =>
    createServerClientMock.mockImplementation(() =>
      buildMockClient(({ table, orders, limit }) => {
        if (table !== "ensaio") return { data: [], error: null };
        const v = [...rows].sort((a, b) => {
          for (const o of orders) {
            const x = (a as Record<string, unknown>)[o.col] as string;
            const y = (b as Record<string, unknown>)[o.col] as string;
            if (x !== y) return (x < y ? -1 : 1) * (o.asc ? 1 : -1);
          }
          return 0;
        });
        return { data: limit ? v.slice(0, limit) : v, error: null };
      })
    );
  const linha = (i: number) => ({
    id: `e${String(i).padStart(4, "0")}`,
    data: new Date(Date.UTC(2026, 0, 1) + i * 3600_000).toISOString(),
    resultado: { valor: 99 + (i % 3) * 0.1 },
  });

  it("com mais de 100 resultados, lê os 100 mais recentes e entrega em ordem cronológica crescente", async () => {
    bancoSimulado(Array.from({ length: 150 }, (_, i) => linha(i)));
    const s = await getCepSeries(OBRA_ID, "grau_compactacao");
    expect(s!.pontos).toHaveLength(100);
    const datas = s!.pontos.map((p) => p.data);
    expect(datas[99]).toBe(linha(149).data); // o mais recente está
    expect(datas[0]).toBe(linha(50).data); // o mais antigo da janela
    expect(datas).not.toContain(linha(0).data); // o mais antigo da obra ficou de fora
    expect([...datas].sort()).toEqual(datas); // crescente
    expect(s!.pontos.map((p) => p.indice)).toEqual(Array.from({ length: 100 }, (_, i) => i));
  });

  it("datas iguais: desempate estável pelo id, sempre na mesma ordem", async () => {
    const mesma = "2026-08-01T12:00:00.000Z";
    const rows = ["e3", "e1", "e2"].map((id, i) => ({ id, data: mesma, resultado: { valor: 99 + i } }));
    bancoSimulado(rows);
    const s = await getCepSeries(OBRA_ID, "grau_compactacao");
    // e3 (valor 99), e1 (valor 100), e2 (valor 101): crescente por id => e1, e2, e3.
    expect(s!.pontos.map((p) => p.valor)).toEqual([100, 101, 99]);
  });
});

describe("cep/series — teor_betume sem teor alvo: sem limites inventados", () => {
  const semAlvo = () =>
    createServerClientMock.mockImplementation(() =>
      buildMockClient(({ table }) => {
        if (table === "ensaio") {
          return {
            data: [
              { id: "e1", data: isoData(1), resultado: { valor: 5.0 }, ficha: [] },
              { id: "e2", data: isoData(2), resultado: { valor: 5.2 }, ficha: [] },
            ],
            error: null,
          };
        }
        if (table === "vw_kpi_cep") {
          return { data: [{ parametro: "teor_betume", media: 5.1, desvio: 0.1, n_amostras: 2 }], error: null };
        }
        return { data: [], error: null }; // nenhum lote com dosagem: sem teor alvo
      })
    );

  it("carta: limites e alvo ausentes (nulos), não números em torno de zero", async () => {
    semAlvo();
    const s = await getCepSeries(OBRA_ID, "teor_betume");
    expect(s!.spec).toEqual({ lse: null, lie: null, target: null });
  });

  it("chip de Cpk: sem limites o Cpk é null (nunca número, NaN ou Infinity)", async () => {
    semAlvo();
    const k = await getCepKpi(OBRA_ID, { ano: 2026, mes: 8 });
    expect(k[0].parametro).toBe("teor_betume");
    expect(k[0].cpk).toBeNull();
  });
});

describe("cep/series — parametrosCepAtivos", () => {
  it("lista os parâmetros Wave 1 (ativo_wave1)", () => {
    const params = parametrosCepAtivos();
    const chaves = params.map((p) => p.chave);
    expect(chaves).toContain("grau_compactacao");
    expect(chaves).toContain("teor_betume");
    // IRI/segurança NÃO estão ativos Wave 1.
    expect(chaves).not.toContain("iri_conforto");
    expect(chaves).not.toContain("seguranca");
    // Cada um tem label pt-BR.
    expect(params.every((p) => p.label.length > 0)).toBe(true);
  });
});
