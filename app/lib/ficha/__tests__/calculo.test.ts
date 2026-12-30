import { describe, it, expect, vi, beforeEach } from "vitest";

const limitesMock = vi.fn();
const projetoMock = vi.fn();
const fe02Mock = vi.fn();
const brutoMock = vi.fn();

vi.mock("server-only", () => ({}));
vi.mock("@/lib/ficha/gmm_leitura", () => ({ contextoGmm: async () => undefined }));
vi.mock("@/lib/ficha/valores_projeto", () => ({
  valoresDeProjeto: (...a: unknown[]) => projetoMock(...a),
  resolverFe02Ref: (...a: unknown[]) => fe02Mock(...a),
  brutoDeProjeto: (...a: unknown[]) => brutoMock(...a),
}));
vi.mock("@/lib/limite_aceite/ficha_gates", () => ({
  getLimitesFichaFlatValues: (...a: unknown[]) => limitesMock(...a),
}));
vi.mock("@/lib/domain/ficha_catalogo/_helpers", () => ({
  getSpec: (fe: string) => (fe === "SEM" ? null : { fe, atributos: [], resultado_bruto: [] }),
  mesclarValoresCalculo: (_s: unknown, a: object, b: object, l: object) => ({ ...a, ...b, ...l }),
  calcular: (_s: unknown, v: Record<string, unknown>) => ({ soma: Number(v.a) + Number(v.b) }),
  validar: (_s: unknown, v: Record<string, unknown>) => (v.a === 0 ? [{ campo: "a", severidade: "erro", mensagem: "zero" }] : []),
}));

import { calcularFicha, calcularParaGravar } from "../calculo";

beforeEach(() => {
  limitesMock.mockReset().mockResolvedValue({ lim_x: 9 });
  projetoMock.mockReset().mockResolvedValue({});
  fe02Mock.mockReset().mockResolvedValue({ valores: {}, invalida: false });
  brutoMock.mockReset().mockResolvedValue({});
});

describe("calcularFicha", () => {
  it("calcula com valor de projeto, limites e FE02 mesclados", async () => {
    fe02Mock.mockResolvedValue({ valores: { b: 3 }, invalida: false });
    const r = await calcularFicha({
      feCode: "FE20",
      obraId: "o1",
      atributos: { a: 1 },
      resultadoBruto: {},
      valoresProjeto: { a: 2 },
    });
    expect(r.resultadoCalc).toEqual({ soma: 5 });
    expect(r.limites).toEqual({ lim_x: 9 });
    expect(r.atributos).toEqual({ a: 2, b: 3 });
    expect(r.fe02Invalida).toBe(false);
  });

  it("FE02 invalida solta a ligação e sinaliza", async () => {
    fe02Mock.mockResolvedValue({ valores: {}, invalida: true });
    const r = await calcularFicha({ feCode: "FE04", obraId: "o1", atributos: { fe02_ref_id: "x" }, resultadoBruto: {}, valoresProjeto: {} });
    expect(r.atributos.fe02_ref_id).toBeNull();
    expect(r.fe02Invalida).toBe(true);
  });

  it("FE fora do catálogo: cálculo vazio", async () => {
    const r = await calcularFicha({ feCode: "SEM", obraId: "o1", atributos: {}, resultadoBruto: {}, valoresProjeto: {} });
    expect(r.resultadoCalc).toEqual({});
    expect(r.inconsistencias).toEqual([]);
  });
});

describe("T-245 — curva do traço no cálculo", () => {
  it("brutoProjeto vence o resultado bruto digitado e volta no retorno (para gravar o valor forçado)", async () => {
    const r = await calcularFicha({
      feCode: "FE20",
      obraId: "o1",
      atributos: { a: 1 },
      resultadoBruto: { b: 1, gr_projeto: "digitado" },
      valoresProjeto: {},
      brutoProjeto: { gr_projeto: "do traço" },
    });
    expect(r.resultadoBruto).toEqual({ b: 1, gr_projeto: "do traço" });
    expect(r.resultadoCalc).toEqual({ soma: 2 });
  });
  it("sem brutoProjeto o bruto fica como veio", async () => {
    const r = await calcularFicha({ feCode: "FE20", obraId: "o1", atributos: { a: 1 }, resultadoBruto: { b: 1 }, valoresProjeto: {} });
    expect(r.resultadoBruto).toEqual({ b: 1 });
  });
  it("calcularParaGravar lê a curva do traço e usa no cálculo", async () => {
    brutoMock.mockResolvedValue({ b: 10 });
    const r = await calcularParaGravar({ feCode: "FE20", obraId: "o1", projetoDosagemId: "d1", atributos: { a: 1 }, resultadoBruto: { b: 1 } });
    expect(brutoMock).toHaveBeenCalledWith("FE20", "d1");
    expect(r.resultado_calc).toEqual({ soma: 11 });
  });
});

describe("calcularParaGravar", () => {
  it("lê o valor de projeto do traço e devolve só os 3 campos de cálculo", async () => {
    projetoMock.mockResolvedValue({ a: 4 });
    const r = await calcularParaGravar({
      feCode: "FE18",
      obraId: "o1",
      projetoDosagemId: "d1",
      atributos: {},
      resultadoBruto: { b: 1 },
    });
    expect(projetoMock).toHaveBeenCalledWith("FE18", "d1");
    expect(r).toEqual({ resultado_calc: { soma: 5 }, inconsistencias: [], limites_aplicados: { lim_x: 9 } });
  });
});
