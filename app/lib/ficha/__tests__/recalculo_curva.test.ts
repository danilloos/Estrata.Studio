import { describe, it, expect, vi, beforeEach } from "vitest";

/** T-245 C3: recálculo das fichas de um traço pela curva nova. Simula primeiro; aprovadas não são regravadas. */
type Row = {
  id: string; obra_id: string; fe_code: string; variante: string | null; status: string; versao: number;
  projeto_dosagem_id: string | null; atributos: Record<string, unknown>; resultado_bruto: Record<string, unknown>;
  resultado_calc: Record<string, unknown>;
};
let fichas: Row[] = [];
const filtros: { eq: Record<string, string> } = { eq: {} };
const updateMock = vi.fn();
const brutoMock = vi.fn();

vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase-server", () => ({
  createServerClient: async () => ({
    from: () => {
      const f: { eq: Record<string, string> } = { eq: {} };
      const b: Record<string, unknown> = {
        select: () => b,
        is: () => b,
        eq: (c: string, v: string) => ((f.eq[c] = v), b),
        then: (res: (v: unknown) => unknown) => {
          filtros.eq = f.eq;
          return Promise.resolve({ data: fichas.filter((r) => r.projeto_dosagem_id === f.eq.projeto_dosagem_id), error: null }).then(res);
        },
      };
      return b;
    },
  }),
}));
vi.mock("@/lib/ficha/gmm_leitura", () => ({ leitorGmm: () => async () => undefined }));
vi.mock("@/lib/ficha/valores_projeto", () => ({
  valoresDeProjeto: async () => ({}),
  resolverFe02Ref: async () => ({ valores: {}, invalida: false }),
  brutoDeProjeto: (...a: unknown[]) => brutoMock(...a),
  CURVA_DE_PROJETO: { FE20: "gr_projeto" },
}));
vi.mock("@/lib/ficha/queries", () => ({ updateFichaBody: (...a: unknown[]) => updateMock(...a) }));
vi.mock("@/lib/limite_aceite/ficha_gates", () => ({ getLimitesFichaFlatValues: async () => ({}) }));
vi.mock("@/lib/domain/ficha_catalogo/_helpers", () => ({
  getSpec: (fe: string) => ({ fe, atributos: [], resultado_bruto: [] }),
  comDefaultsDeSelect: (_c: unknown, v: Record<string, unknown>) => v,
  mesclarValoresCalculo: (_s: unknown, a: object, b: object, l: object) => ({ ...a, ...b, ...l }),
  calcular: (_s: unknown, v: Record<string, unknown>) => ({ curva: v.gr_projeto ?? null }),
  validar: () => [],
}));

import { recalcularFichasDoTraco } from "../recalculo_curva";

const D1 = "d0000000-0000-4000-8000-000000000001";
const OBRA = "a0000000-0000-4000-8000-000000000001";
const ficha = (o: Partial<Row>): Row => ({
  id: "f1", obra_id: OBRA, fe_code: "FE20", variante: null, status: "em_ensaio", versao: 2, projeto_dosagem_id: D1,
  atributos: {}, resultado_bruto: { gr_projeto: "velha" }, resultado_calc: { curva: "velha" }, ...o,
});

beforeEach(() => {
  fichas = [];
  updateMock.mockReset().mockResolvedValue({ id: "f1", versao: 3 });
  brutoMock.mockReset().mockResolvedValue({ gr_projeto: "nova" });
});

describe("recalcularFichasDoTraco", () => {
  it("simular: conta o que mudaria (abertas × terminais) e NÃO grava nada", async () => {
    fichas = [
      ficha({ id: "a1" }),
      ficha({ id: "a2", resultado_calc: { curva: "nova" } }), // já bate com a curva do traço
      ficha({ id: "t1", status: "validado" }),
      ficha({ id: "t2", status: "reprovado" }),
    ];
    const r = await recalcularFichasDoTraco({ dosagemId: D1, simular: true });
    expect(r).toEqual({ total: 4, mudariamAbertas: 1, mudariamTerminais: 2, recalculadas: 0, falhas: 0 });
    expect(updateMock).not.toHaveBeenCalled();
    expect(filtros.eq.projeto_dosagem_id).toBe(D1);
  });

  it("aplicar: regrava só as abertas que mudam (bruto forçado + calc novo); terminais ficam como estão", async () => {
    fichas = [ficha({ id: "a1" }), ficha({ id: "t1", status: "validado" })];
    const r = await recalcularFichasDoTraco({ dosagemId: D1, simular: false });
    expect(r).toEqual({ total: 2, mudariamAbertas: 1, mudariamTerminais: 1, recalculadas: 1, falhas: 0 });
    expect(updateMock).toHaveBeenCalledTimes(1);
    const [id, obra, payload, versao] = updateMock.mock.calls[0];
    expect(id).toBe("a1");
    expect(obra).toBe(OBRA);
    expect(versao).toBe(2);
    expect(payload.resultado_bruto).toEqual({ gr_projeto: "nova" });
    expect(payload.resultado_calc).toEqual({ curva: "nova" });
  });

  it("traço sem curva completa: nada muda", async () => {
    brutoMock.mockResolvedValue({});
    fichas = [ficha({ id: "a1" })];
    const r = await recalcularFichasDoTraco({ dosagemId: D1, simular: false });
    expect(r).toMatchObject({ total: 1, mudariamAbertas: 0, recalculadas: 0 });
    expect(updateMock).not.toHaveBeenCalled();
  });

  it("falha ao gravar uma ficha conta como falha e segue com as outras", async () => {
    fichas = [ficha({ id: "a1" }), ficha({ id: "a2" })];
    updateMock.mockResolvedValueOnce({ error: "versão mudou" }).mockResolvedValueOnce({ id: "a2", versao: 3 });
    const r = await recalcularFichasDoTraco({ dosagemId: D1, simular: false });
    expect(r).toMatchObject({ recalculadas: 1, falhas: 1 });
  });

  it("FE sem curva de projeto no mapa é ignorada", async () => {
    fichas = [ficha({ id: "x", fe_code: "FE22" })];
    const r = await recalcularFichasDoTraco({ dosagemId: D1, simular: true });
    expect(r.total).toBe(0);
  });
});
