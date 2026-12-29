import { describe, it, expect, vi, beforeEach } from "vitest";

type Row = {
  id: string;
  obra_id: string;
  fe_code: string;
  variante: string | null;
  status: string;
  versao: number;
  projeto_dosagem_id?: string | null;
  atributos: Record<string, unknown>;
  resultado_bruto: Record<string, unknown>;
  resultado_calc: Record<string, unknown>;
};

let fichas: Row[] = [];
let filtros: { feCodes?: string[]; obraId?: string } = {};
const updateMock = vi.fn();
const limitesMock = vi.fn();
const projetoMock = vi.fn();
const brutoMock = vi.fn();
const fe02Mock = vi.fn();

vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase-server", () => ({
  createServerClient: async () => ({
    from: () => {
      const f: { eq: Record<string, string>; in: Record<string, string[]>; notIn?: string[] } = { eq: {}, in: {} };
      const b: Record<string, unknown> = {
        select: () => b,
        is: () => b,
        eq: (c: string, v: string) => ((f.eq[c] = v), b),
        in: (c: string, v: string[]) => ((f.in[c] = v), b),
        not: (_c: string, _op: string, v: string) => ((f.notIn = v.slice(1, -1).split(",")), b),
        then: (res: (v: unknown) => unknown) => {
          filtros = { feCodes: f.in.fe_code, obraId: f.eq.obra_id };
          const data = fichas.filter(
            (r) =>
              (!f.in.fe_code || f.in.fe_code.includes(r.fe_code)) &&
              (!f.eq.obra_id || r.obra_id === f.eq.obra_id) &&
              !(f.notIn ?? []).includes(r.status)
          );
          return Promise.resolve({ data, error: null }).then(res);
        },
      };
      return b;
    },
  }),
}));
vi.mock("@/lib/ficha/gmm_leitura", () => ({ leitorGmm: () => async () => undefined }));
vi.mock("@/lib/ficha/valores_projeto", () => ({
  valoresDeProjeto: (...a: unknown[]) => projetoMock(...a),
  resolverFe02Ref: (...a: unknown[]) => fe02Mock(...a),
  brutoDeProjeto: (...a: unknown[]) => brutoMock(...a),
}));
vi.mock("@/lib/ficha/queries", () => ({ updateFichaBody: (...a: unknown[]) => updateMock(...a) }));
vi.mock("@/lib/limite_aceite/ficha_gates", () => ({
  LIM_POR_FICHA: { FE22: ["lim_meta_gc_min"], FE33: ["lim_meta_gc_min"], FE20: ["lim_vol_pbf_min"] },
  getLimitesFichaFlatValues: (...a: unknown[]) => limitesMock(...a),
}));
vi.mock("@/lib/domain/ficha_catalogo/_helpers", () => ({
  getSpec: (fe: string) => ({ fe, atributos: [], resultado_bruto: [] }),
  comDefaultsDeSelect: (_c: unknown, v: Record<string, unknown>) => v,
  mesclarValoresCalculo: (_s: unknown, a: object, b: object, l: object) => ({ ...a, ...b, ...l }),
  calcular: (_s: unknown, v: Record<string, unknown>) => ({ ok_gc: Number(v.gc) >= Number(v.lim_meta_gc_min) }),
  validar: () => [],
}));

import { recalcularFichasAbertas } from "../recalculo";

const OBRA_A = "a0000000-0000-4000-8000-000000000001";
const OBRA_B = "b0000000-0000-4000-8000-000000000002";
const ficha = (o: Partial<Row>): Row => ({
  id: "f1", obra_id: OBRA_A, fe_code: "FE22", variante: null, status: "em_ensaio", versao: 3,
  atributos: {}, resultado_bruto: { gc: 98 }, resultado_calc: { ok_gc: true }, ...o,
});

describe("recalcularFichasAbertas", () => {
  beforeEach(() => {
    updateMock.mockReset();
    limitesMock.mockReset();
    projetoMock.mockReset().mockResolvedValue({});
    brutoMock.mockReset().mockResolvedValue({});
    fe02Mock.mockReset().mockResolvedValue({ valores: {}, invalida: false });
    updateMock.mockResolvedValue({ id: "x", versao: 4 });
    limitesMock.mockResolvedValue({ lim_meta_gc_min: 99 });
    filtros = {};
  });

  it("ficha aberta afetada recebe os limites novos e conta como mudada", async () => {
    fichas = [ficha({})];
    const r = await recalcularFichasAbertas({ obraId: OBRA_A, tipo: "meta_gc" });
    expect(limitesMock).toHaveBeenCalledWith("FE22", OBRA_A, undefined);
    expect(updateMock).toHaveBeenCalledWith(
      "f1", OBRA_A,
      { resultado_calc: { ok_gc: false }, inconsistencias: [], limites_aplicados: { lim_meta_gc_min: 99 } },
      3
    );
    expect(r).toEqual({ recalculadas: 1, falhas: 0 });
  });

  it("S3a.4: ficha com traço recalcula com o valor de projeto do traço", async () => {
    fichas = [ficha({ resultado_bruto: {}, projeto_dosagem_id: "d1", resultado_calc: { ok_gc: false } })];
    projetoMock.mockResolvedValue({ gc: 100 });
    const r = await recalcularFichasAbertas({ obraId: OBRA_A, tipo: "meta_gc" });
    expect(projetoMock).toHaveBeenCalledWith("FE22", "d1");
    expect(updateMock.mock.calls[0][2].resultado_calc).toEqual({ ok_gc: true });
    expect(r).toEqual({ recalculadas: 1, falhas: 0 });
  });

  it("T-245: ficha com traço que tem curva recalcula com a curva do traço e grava o bruto forçado", async () => {
    fichas = [ficha({ resultado_bruto: { gc: 1 }, projeto_dosagem_id: "d1", resultado_calc: { ok_gc: false } })];
    brutoMock.mockResolvedValue({ gc: 100 });
    const r = await recalcularFichasAbertas({ obraId: OBRA_A, tipo: "meta_gc" });
    expect(brutoMock).toHaveBeenCalledWith("FE22", "d1");
    expect(updateMock.mock.calls[0][2].resultado_calc).toEqual({ ok_gc: true });
    expect(updateMock.mock.calls[0][2].resultado_bruto).toEqual({ gc: 100 });
    expect(r.recalculadas).toBe(1);
  });

  it("T-245: sem curva no traço o resultado bruto não é regravado", async () => {
    fichas = [ficha({ resultado_bruto: { gc: 100 }, resultado_calc: { ok_gc: false } })];
    await recalcularFichasAbertas({ obraId: OBRA_A, tipo: "meta_gc" });
    expect(updateMock.mock.calls[0][2]).not.toHaveProperty("resultado_bruto");
  });

  it("S3b.3: ficha com fe02_ref_id recalcula com a referência da FE02", async () => {
    fichas = [ficha({ resultado_bruto: {}, atributos: { fe02_ref_id: "r1" }, resultado_calc: { ok_gc: false } })];
    fe02Mock.mockResolvedValue({ valores: { gc: 100 }, invalida: false });
    await recalcularFichasAbertas({ obraId: OBRA_A, tipo: "meta_gc" });
    expect(fe02Mock).toHaveBeenCalledWith("FE22", "r1", OBRA_A);
    expect(updateMock.mock.calls[0][2].resultado_calc).toEqual({ ok_gc: true });
    expect(updateMock.mock.calls[0][2]).not.toHaveProperty("atributos");
  });

  it("S3b.4b: FE02 de referência inválida solta a ligação (fe02_ref_id null nos atributos)", async () => {
    fichas = [ficha({ resultado_bruto: {}, atributos: { fe02_ref_id: "r1", x: 1 } })];
    fe02Mock.mockResolvedValue({ valores: {}, invalida: true });
    await recalcularFichasAbertas({ obraId: OBRA_A, tipo: "meta_gc" });
    expect(updateMock.mock.calls[0][2].atributos).toEqual({ fe02_ref_id: null, x: 1 });
  });

  it("não conta ficha cujo resultado não mudou, mas grava os limites aplicados", async () => {
    fichas = [ficha({ resultado_calc: { ok_gc: false } })];
    const r = await recalcularFichasAbertas({ obraId: OBRA_A, tipo: "meta_gc" });
    expect(updateMock).toHaveBeenCalledTimes(1);
    expect(r).toEqual({ recalculadas: 0, falhas: 0 });
  });

  it("aoProgresso: (0, total) no início e (n, total) a cada ficha, inclusive a que falha", async () => {
    fichas = [ficha({}), ficha({ id: "f2" }), ficha({ id: "f3" })];
    updateMock.mockResolvedValueOnce({ id: "x", versao: 4 }).mockRejectedValueOnce(new Error("x")).mockResolvedValueOnce({ id: "x", versao: 4 });
    const aoProgresso = vi.fn();
    const r = await recalcularFichasAbertas({ obraId: OBRA_A, tipo: "meta_gc", aoProgresso });
    expect(aoProgresso.mock.calls).toEqual([[0, 3], [1, 3], [2, 3], [3, 3]]);
    expect(r.falhas).toBe(1);
  });

  it("aoProgresso: sem fichas afetadas, avisa (0, 0)", async () => {
    fichas = [];
    const aoProgresso = vi.fn();
    await recalcularFichasAbertas({ obraId: OBRA_A, tipo: "meta_gc", aoProgresso });
    expect(aoProgresso.mock.calls).toEqual([[0, 0]]);
  });

  it("ficha validada (terminal) não é tocada", async () => {
    fichas = [ficha({ status: "validado" }), ficha({ id: "f2", status: "reprovado" })];
    const r = await recalcularFichasAbertas({ obraId: OBRA_A, tipo: "meta_gc" });
    expect(updateMock).not.toHaveBeenCalled();
    expect(r).toEqual({ recalculadas: 0, falhas: 0 });
  });

  it("ficha de FE que não usa o tipo não é tocada", async () => {
    fichas = [ficha({ fe_code: "FE20" }), ficha({ id: "f2", fe_code: "FE33" })];
    const r = await recalcularFichasAbertas({ obraId: OBRA_A, tipo: "meta_gc" });
    expect(filtros.feCodes?.sort()).toEqual(["FE22", "FE33"]);
    expect(updateMock).toHaveBeenCalledTimes(1);
    expect(updateMock.mock.calls[0][0]).toBe("f2");
    expect(r.recalculadas).toBe(1);
  });

  it("obraId null cobre todas as obras, cada uma com os limites da sua obra", async () => {
    fichas = [ficha({}), ficha({ id: "f2", obra_id: OBRA_B })];
    const r = await recalcularFichasAbertas({ obraId: null, tipo: "meta_gc" });
    expect(filtros.obraId).toBeUndefined();
    expect(limitesMock).toHaveBeenCalledWith("FE22", OBRA_A, undefined);
    expect(limitesMock).toHaveBeenCalledWith("FE22", OBRA_B, undefined);
    expect(r.recalculadas).toBe(2);
  });

  it("obraId informado filtra só essa obra", async () => {
    fichas = [ficha({}), ficha({ id: "f2", obra_id: OBRA_B })];
    await recalcularFichasAbertas({ obraId: OBRA_B, tipo: "meta_gc" });
    expect(updateMock).toHaveBeenCalledTimes(1);
    expect(updateMock.mock.calls[0][1]).toBe(OBRA_B);
  });

  it("erro de uma ficha não interrompe as outras e entra nas falhas", async () => {
    fichas = [ficha({}), ficha({ id: "f2" }), ficha({ id: "f3" })];
    updateMock
      .mockResolvedValueOnce({ error: "boom" })
      .mockResolvedValueOnce({ id: "f2", versao: 4 })
      .mockRejectedValueOnce(new Error("rede"));
    const r = await recalcularFichasAbertas({ obraId: OBRA_A, tipo: "meta_gc" });
    expect(updateMock).toHaveBeenCalledTimes(3);
    expect(r).toEqual({ recalculadas: 1, falhas: 2 });
  });
});
