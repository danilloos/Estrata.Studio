import { describe, it, expect, vi, beforeEach } from "vitest";

/** DECISÃO-474 item 3: ensaio validado ou corrigido leva o valor às fichas abertas; a validada não é tocada. */
type Linha = Record<string, unknown>;
let fichas: Linha[] = [];
const filtros: [string, unknown][] = [];
const gravar = vi.fn();
const opcoesMock = vi.fn();

vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase-server", () => ({
  createServerClient: async () => ({
    from: () => {
      const b: Record<string, unknown> = {};
      for (const m of ["select", "eq", "in", "is", "not"]) b[m] = (...a: unknown[]) => (filtros.push([m, a]), b);
      b.then = (res: (v: unknown) => unknown) => Promise.resolve({ data: fichas, error: null }).then(res);
      return b;
    },
  }),
}));
vi.mock("@/lib/ficha/queries", () => ({ updateFichaBody: (...a: unknown[]) => gravar(...a) }));
vi.mock("@/lib/ficha/gmm_leitura", () => ({ listarGmmValidadas: () => opcoesMock(), contextoGmm: async () => undefined }));
vi.mock("@/lib/ficha/valores_projeto", () => ({
  valoresDeProjeto: async () => ({}),
  resolverFe02Ref: async () => ({ valores: {}, invalida: false }),
  brutoDeProjeto: async () => ({}),
}));
vi.mock("@/lib/limite_aceite/ficha_gates", () => ({ getLimitesFichaFlatValues: async () => ({}) }));

import { recalcularFichasDaGmm } from "../recalculo_gmm";

const ficha = (o: Linha): Linha => ({ id: "f", fe_code: "FE22", variante: null, versao: 3, projeto_dosagem_id: "T1", atributos: {}, resultado_bruto: {}, ...o });
const ensaio = { id: "e1", tracoId: "T1" };

beforeEach(() => {
  filtros.length = 0;
  gravar.mockReset().mockResolvedValue({ id: "f", versao: 4 });
  opcoesMock.mockReset().mockResolvedValue([{ id: "e1", codigo: "PCS-1", gmm: 2.5, validadoEm: "2031-08-01T00:00:00Z", tracoId: "T1" }]);
});

describe("recalcularFichasDaGmm", () => {
  it("leva o valor à ficha do mesmo traço e à que escolheu o ensaio; as outras ficam", async () => {
    fichas = [
      ficha({ id: "mesmo" }),
      ficha({ id: "escolheu", projeto_dosagem_id: null, atributos: { gmm_ref_id: "e1" } }),
      ficha({ id: "digitou", atributos: { gmm_ref_id: "manual" } }),
      ficha({ id: "outro", projeto_dosagem_id: "T2" }),
      ficha({ id: "sem", projeto_dosagem_id: null }),
    ];
    expect(await recalcularFichasDaGmm(ensaio, "o1")).toEqual({ recalculadas: 2, falhas: 0 });
    expect(gravar.mock.calls.map((c) => c[0])).toEqual(["mesmo", "escolheu"]);
    expect(gravar.mock.calls[0][2]).toMatchObject({
      atributos: { gmm_ref_origem_id: "e1" },
      resultado_bruto: { densidade_maxima_teorica_gmm: 2.5 },
    });
    expect(gravar.mock.calls[0][3]).toBe(3);
  });
  it("só lê ficha aberta da obra", async () => {
    fichas = [];
    await recalcularFichasDaGmm(ensaio, "o1");
    expect(filtros).toContainEqual(["not", ["status", "in", expect.stringContaining("validado")]]);
    expect(filtros).toContainEqual(["eq", ["obra_id", "o1"]]);
  });
  it("ensaio em correção (sem opção válida): valor e origem ficam, nada é gravado", async () => {
    opcoesMock.mockResolvedValue([]);
    fichas = [ficha({ atributos: { gmm_ref_origem_id: "e1" }, resultado_bruto: { densidade_maxima_teorica_gmm: 2.4 } })];
    expect(await recalcularFichasDaGmm(ensaio, "o1")).toEqual({ recalculadas: 0, falhas: 0 });
    expect(gravar).not.toHaveBeenCalled();
  });
  it("ficha alterada por outra pessoa no meio conta como falha", async () => {
    gravar.mockResolvedValue({ error: "mudou", conflito: true });
    fichas = [ficha({})];
    expect(await recalcularFichasDaGmm(ensaio, "o1")).toEqual({ recalculadas: 0, falhas: 1 });
  });
});
