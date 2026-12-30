import { describe, it, expect, vi, beforeEach } from "vitest";

/** DECISÃO-474 itens 4 e 5: traço opcional na ficha de mistura asfáltica. */
let tabelas: Record<string, unknown> = {};
const lidas: string[] = [];
let patch: Record<string, unknown> | null = null;
let gravou = true;
const soLab = vi.fn();
const valores = vi.fn();
const gmm = vi.fn();

vi.mock("server-only", () => ({}));
vi.mock("@/lib/auth", () => ({ ehSoLaboratorio: () => soLab(), requireUser: async () => ({ id: "u1" }) }));
vi.mock("@/lib/supabase-server", () => ({
  createServerClient: async () => ({
    from: (t: string) => {
      lidas.push(t);
      let escrita = false;
      const b: Record<string, unknown> = {};
      for (const m of ["select", "eq", "is", "not", "order"]) b[m] = () => b;
      b.update = (p: Record<string, unknown>) => ((patch = p), (escrita = true), b);
      b.maybeSingle = async () => ({ data: escrita ? (gravou ? { id: "f1" } : null) : tabelas[t], error: null });
      b.then = (res: (v: unknown) => unknown) => Promise.resolve({ data: tabelas[t], error: null }).then(res);
      return b;
    },
  }),
}));
vi.mock("@/lib/ficha/valores_projeto", () => ({
  valoresDeProjeto: (...a: unknown[]) => valores(...a),
  resolverFe02Ref: async () => ({ valores: {}, invalida: false }),
  brutoDeProjeto: async () => ({}),
}));
vi.mock("@/lib/ficha/gmm_leitura", () => ({ contextoGmm: (...a: unknown[]) => gmm(...a) }));
vi.mock("@/lib/limite_aceite/ficha_gates", () => ({ getLimitesFichaFlatValues: async () => ({}) }));

import { listTracosParaFicha, rotuloDoTraco, updateFichaTraco } from "../traco";

const traco = (id: string, o = {}) => ({ id, numero: `PD-${id}`, faixa: "C", teor_ligante_alvo: 5.2, ativo: true, status: "aprovado", ...o });

beforeEach(() => {
  lidas.length = 0;
  patch = null;
  gravou = true;
  soLab.mockReset().mockResolvedValue(false);
  valores.mockReset().mockResolvedValue({});
  gmm.mockReset().mockResolvedValue({ tracoId: "T1", opcoes: [] });
  tabelas = {
    obra: { projeto_id: "p1" },
    projeto_dosagem: [traco("T1"), traco("T2", { ativo: false }), traco("T3", { status: "obsoleto" })],
    ficha_en_saio: {
      id: "f1", status: "em_ensaio", fe_code: "FE22", variante: null, versao: 4, projeto_dosagem_id: null, lote_usinagem_id: null,
      atributos: { executor: "A" }, resultado_bruto: { densidade_maxima_teorica_gmm: 2.4 },
    },
  };
});

describe("listTracosParaFicha", () => {
  it("só os traços em uso, com nome, faixa e teor; o da ficha entra mesmo fora de uso", async () => {
    expect((await listTracosParaFicha("o1")).map((t) => t.id)).toEqual(["T1"]);
    expect((await listTracosParaFicha("o1", "T3")).map((t) => t.id)).toEqual(["T1", "T3"]);
    expect(rotuloDoTraco(traco("T1"))).toBe("PD-T1, faixa C, teor de projeto 5,2%");
    expect(rotuloDoTraco(traco("T1", { faixa: null, teor_ligante_alvo: null }))).toBe("PD-T1");
  });
  it("laboratório lê só a visão mínima", async () => {
    soLab.mockResolvedValue(true);
    tabelas.vw_laboratorio_traco_obra = [traco("T1")];
    expect(await listTracosParaFicha("o1")).toHaveLength(1);
    expect(lidas).toEqual(["vw_laboratorio_traco_obra"]);
  });
});

describe("updateFichaTraco", () => {
  it("grava o traço e já traz a densidade máxima dele", async () => {
    gmm.mockResolvedValue({ tracoId: "T1", opcoes: [{ id: "e1", codigo: "PCS-1", gmm: 2.5, validadoEm: null, tracoId: "T1" }] });
    expect(await updateFichaTraco("f1", "o1", "T1")).toEqual({ loteId: null });
    expect(patch).toMatchObject({
      projeto_dosagem_id: "T1",
      atualizado_por: "u1",
      atributos: { executor: "A", gmm_ref_origem_id: "e1" },
      resultado_bruto: { densidade_maxima_teorica_gmm: 2.5 },
    });
  });
  it("trocar de traço tira o que veio do anterior; o digitado fica", async () => {
    const f = tabelas.ficha_en_saio as Record<string, unknown>;
    f.projeto_dosagem_id = "T9";
    f.atributos = { executor: "A", temp: 150, gmm_ref_origem_id: "velho" };
    valores.mockImplementation(async (_fe: string, id: string | null) => (id === "T9" ? { temp: 150 } : {}));
    await updateFichaTraco("f1", "o1", null);
    expect(patch).toMatchObject({ projeto_dosagem_id: null, atributos: { executor: "A" }, resultado_bruto: {} });
    expect(patch!.atributos).not.toHaveProperty("temp");
    expect(patch!.atributos).not.toHaveProperty("gmm_ref_origem_id");
    expect(patch!.resultado_bruto).not.toHaveProperty("densidade_maxima_teorica_gmm");
  });
  it("valor digitado à mão não sai com a troca de traço", async () => {
    await updateFichaTraco("f1", "o1", "T1");
    expect(patch!.resultado_bruto).toEqual({ densidade_maxima_teorica_gmm: 2.4 });
  });
  it("ensaios não lidos: não troca a mistura; soltar a mistura não depende da lista", async () => {
    gmm.mockResolvedValue(undefined);
    expect((await updateFichaTraco("f1", "o1", "T1")).error).toContain("Não foi possível ler os ensaios de densidade máxima");
    expect(patch).toBeNull();
    (tabelas.ficha_en_saio as Record<string, unknown>).projeto_dosagem_id = "T1";
    expect((await updateFichaTraco("f1", "o1", null)).error).toBeUndefined();
    (tabelas.ficha_en_saio as Record<string, unknown>).fe_code = "FE34";
    (tabelas.ficha_en_saio as Record<string, unknown>).projeto_dosagem_id = null;
    expect((await updateFichaTraco("f1", "o1", "T1")).error).toBeUndefined();
  });
  it("recusa traço de outra concessão, ficha encerrada, ficha que não é de mistura e gravação concorrente", async () => {
    expect((await updateFichaTraco("f1", "o1", "TX")).error).toContain("não encontrada na concessão");
    const f = tabelas.ficha_en_saio as Record<string, unknown>;
    f.status = "validado";
    expect((await updateFichaTraco("f1", "o1", "T1")).error).toContain("finalizada");
    f.status = "rascunho";
    f.fe_code = "FE02";
    expect((await updateFichaTraco("f1", "o1", "T1")).error).toContain("mistura asfáltica");
    expect(patch).toBeNull();
    f.fe_code = "FE22";
    gravou = false;
    expect((await updateFichaTraco("f1", "o1", "T1")).error).toContain("Recarregue");
  });
});
