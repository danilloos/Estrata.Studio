import { describe, it, expect, vi, beforeEach } from "vitest";

/** DECISÃO-474: a densidade máxima entra no cálculo pelo contexto que o chamador lê; sem contexto, nada muda. */
const contexto = vi.fn();
vi.mock("server-only", () => ({}));
vi.mock("@/lib/ficha/gmm_leitura", () => ({ contextoGmm: (...a: unknown[]) => contexto(...a) }));
vi.mock("@/lib/ficha/valores_projeto", () => ({
  valoresDeProjeto: async () => ({}),
  resolverFe02Ref: async () => ({ valores: {}, invalida: false }),
  brutoDeProjeto: async () => ({}),
}));
vi.mock("@/lib/limite_aceite/ficha_gates", () => ({ getLimitesFichaFlatValues: async () => ({}) }));

import { calcularFicha, calcularParaGravar } from "../calculo";

const T1 = "d0000000-0000-4000-8000-000000000001";
const F34 = "f3400000-0000-4000-8000-000000000001";
const opcoes = [{ id: F34, codigo: "PCS-9", gmm: 2.5, validadoEm: "2031-08-01T00:00:00Z", tracoId: T1 }];
const base = { feCode: "FE22", obraId: "o1", atributos: {}, resultadoBruto: { densidade_maxima_teorica_gmm: 2.4 }, valoresProjeto: {} };

beforeEach(() => contexto.mockReset().mockResolvedValue({ tracoId: T1, opcoes }));

describe("calcularFicha com densidade máxima", () => {
  it("mesmo traço: o valor do ensaio vence o digitado e a origem é gravada", async () => {
    const r = await calcularFicha({ ...base, gmm: { tracoId: T1, opcoes } });
    expect(r.resultadoBruto.densidade_maxima_teorica_gmm).toBe(2.5);
    expect(r.atributos.gmm_ref_origem_id).toBe(F34);
    expect(r.gmmAplicada).toEqual({ bruto: { densidade_maxima_teorica_gmm: 2.5 }, atributos: { gmm_ref_origem_id: F34 } });
  });
  it("sem contexto (ficha encerrada ou leitura que falhou): o gravado fica", async () => {
    const r = await calcularFicha(base);
    expect(r.resultadoBruto.densidade_maxima_teorica_gmm).toBe(2.4);
    expect(r.gmmAplicada).toBeNull();
  });
  it("valor e origem já gravados: nada a regravar", async () => {
    const r = await calcularFicha({
      ...base,
      atributos: { gmm_ref_origem_id: F34 },
      resultadoBruto: { densidade_maxima_teorica_gmm: 2.5 },
      gmm: { tracoId: T1, opcoes },
    });
    expect(r.gmmAplicada).toBeNull();
  });
});

describe("calcularParaGravar com densidade máxima", () => {
  const args = { feCode: "FE22", obraId: "o1", projetoDosagemId: T1, atributos: { executor: "A" }, resultadoBruto: { massa_seca: 1 } };
  it("devolve também atributos e bruto quando o ensaio passou valor", async () => {
    const r = await calcularParaGravar(args);
    expect(contexto).toHaveBeenCalledWith("FE22", "o1", T1);
    expect(r.resultado_bruto).toEqual({ massa_seca: 1, densidade_maxima_teorica_gmm: 2.5 });
    expect(r.atributos).toEqual({ executor: "A", gmm_ref_origem_id: F34 });
  });
  it("ficha encerrada: não lê ensaio nem mexe no corpo", async () => {
    const r = await calcularParaGravar({ ...args, manterGmm: true });
    expect(contexto).not.toHaveBeenCalled();
    expect(r).not.toHaveProperty("resultado_bruto");
    expect(r).not.toHaveProperty("atributos");
  });
});
