import { describe, it, expect, vi, beforeEach } from "vitest";

// T-195 — aba LAB gravada como ensaios ligados à camada (SPECS §Sondagens §3.7, §11).

const h = vi.hoisted(() => ({
  filas: {} as Record<string, { data: unknown; error: unknown }[]>,
  inseridos: [] as Record<string, unknown>[],
  erroInsert: null as unknown,
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/logger", () => ({ logger: { warn: vi.fn(), error: vi.fn() } }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => ({ id: "u1" }) }));
vi.mock("@/lib/supabase-server", () => ({
  createServerClient: async () => ({
    from: (tabela: string) => {
      const c: Record<string, unknown> = {};
      for (const op of ["select", "eq", "in", "is", "order"]) c[op] = () => c;
      const prox = () => h.filas[tabela]?.shift() ?? { data: null, error: null };
      c.maybeSingle = async () => prox();
      c.then = (ok: (v: unknown) => unknown) => Promise.resolve(prox()).then(ok);
      c.insert = (linhas: Record<string, unknown>[]) => {
        h.inseridos.push(...linhas);
        return { then: (ok: (v: unknown) => unknown) => Promise.resolve({ error: h.erroInsert }).then(ok) };
      };
      return c;
    },
  }),
}));

import { gravarLabDoFuro } from "../laboratorio";

const SONDAGEM = { tenant_id: "t1", codigo: "PP-01", data_inicio: "2015-04-09" };
const CAMADAS = [
  { id: "c-base", amostra_codigo: "PP-01-BASE", prof_de_m: "0.09", prof_ate_m: "0.29", descricao: "Base cascalho" },
  { id: "c-sb", amostra_codigo: "PP-01-SB", prof_de_m: "0.29", prof_ate_m: "0.47", descricao: "Sub-base" },
];

beforeEach(() => {
  h.filas = {};
  h.inseridos = [];
  h.erroInsert = null;
});

describe("gravarLabDoFuro", () => {
  it("cria um ensaio por grupo, ligado à camada da amostra, na obra informada e na data do furo", async () => {
    h.filas.sondagem = [{ data: SONDAGEM, error: null }];
    h.filas.sondagem_camada = [{ data: CAMADAS, error: null }];
    h.filas.ensaio = [{ data: [], error: null }];
    const r = await gravarLabDoFuro("s1", "obra-1", [{ amostra_codigo: "PP-01-BASE", isc_pct: 96, gc_pct: 99.2 }]);
    expect(r).toEqual({ ok: true, criados: 2, existentes: 0 });
    expect(h.inseridos.map((e) => e.tipo)).toEqual(["compactacao_isc_cbr", "densidade_in_situ"]);
    expect(h.inseridos[0]).toMatchObject({
      tenant_id: "t1", obra_id: "obra-1", ref_tipo: "sondagem_camada", ref_id: "c-base",
      familia: "solos_agregados", etapa: "laboratorio", data: "2015-04-09T12:00:00-03:00", criado_por: "u1",
      resultado: { valor: 96, unidade: "%" },
    });
    expect(String(h.inseridos[0].ref_label)).toContain("PP-01");
  });

  it("reimportar não duplica: ensaio do mesmo tipo na mesma camada é mantido", async () => {
    h.filas.sondagem = [{ data: SONDAGEM, error: null }];
    h.filas.sondagem_camada = [{ data: CAMADAS, error: null }];
    h.filas.ensaio = [{ data: [{ ref_id: "c-base", tipo: "compactacao_isc_cbr" }], error: null }];
    const r = await gravarLabDoFuro("s1", "obra-1", [
      { amostra_codigo: "PP-01-BASE", isc_pct: 96, data_ensaio: "2015-05-01" },
      { amostra_codigo: "PP-01-SB", isc_pct: 38 },
    ]);
    expect(r).toEqual({ ok: true, criados: 1, existentes: 1 });
    expect(h.inseridos).toHaveLength(1);
    expect(h.inseridos[0]).toMatchObject({ ref_id: "c-sb", data: "2015-04-09T12:00:00-03:00" });
  });

  it("data do ensaio prevalece sobre a do furo", async () => {
    h.filas.sondagem = [{ data: SONDAGEM, error: null }];
    h.filas.sondagem_camada = [{ data: CAMADAS, error: null }];
    h.filas.ensaio = [{ data: [], error: null }];
    await gravarLabDoFuro("s1", "obra-1", [{ amostra_codigo: "PP-01-SB", isc_pct: 38, data_ensaio: "2015-05-01" }]);
    expect(h.inseridos[0].data).toBe("2015-05-01T12:00:00-03:00");
  });

  it("sem data de execução usa a data do documento (acervo)", async () => {
    h.filas.sondagem = [{ data: { ...SONDAGEM, data_inicio: null, data_documento: "2015-01-15" }, error: null }];
    h.filas.sondagem_camada = [{ data: CAMADAS, error: null }];
    h.filas.ensaio = [{ data: [], error: null }];
    await gravarLabDoFuro("s1", "obra-1", [{ amostra_codigo: "PP-01-SB", isc_pct: 38 }]);
    expect(h.inseridos[0].data).toBe("2015-01-15T12:00:00-03:00");
  });

  it("amostra sem camada gravada → erro, nada inserido", async () => {
    h.filas.sondagem = [{ data: SONDAGEM, error: null }];
    h.filas.sondagem_camada = [{ data: CAMADAS, error: null }];
    h.filas.ensaio = [{ data: [], error: null }];
    const r = await gravarLabDoFuro("s1", "obra-1", [{ amostra_codigo: "XX", isc_pct: 1 }]);
    expect(r).toMatchObject({ ok: false, error: expect.stringContaining("XX") });
    expect(h.inseridos).toEqual([]);
  });

  it("furo invisível (RLS) → erro sem consultar o resto", async () => {
    h.filas.sondagem = [{ data: null, error: null }];
    const r = await gravarLabDoFuro("s1", "obra-1", [{ amostra_codigo: "PP-01-BASE", isc_pct: 96 }]);
    expect(r.ok).toBe(false);
    expect(h.inseridos).toEqual([]);
  });

  it("falha do insert vira erro legível", async () => {
    h.filas.sondagem = [{ data: SONDAGEM, error: null }];
    h.filas.sondagem_camada = [{ data: CAMADAS, error: null }];
    h.filas.ensaio = [{ data: [], error: null }];
    h.erroInsert = { message: "permission denied" };
    const r = await gravarLabDoFuro("s1", "obra-1", [{ amostra_codigo: "PP-01-BASE", isc_pct: 96 }]);
    expect(r).toMatchObject({ ok: false, error: expect.not.stringContaining("permission denied") });
  });
});
