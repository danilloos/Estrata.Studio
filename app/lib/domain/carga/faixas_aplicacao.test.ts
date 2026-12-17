/**
 * Faixas da aplicação por descarga (fatia 3): escolha da candidata por faixa, cruzamento de conjuntos e aviso de
 * sobreposição. Cálculo puro; espelha o gatilho de sobreposição da migration 0202.
 */
import { describe, it, expect } from "vitest";
import { avisosSobreposicao, candidatasPorFaixa, faixasCruzam, unirFaixas } from "./faixas_aplicacao";

const EU = "u-eu";
const OUTRO = "u-outro";
const ap = (id: string, faixas: string[], extra: Partial<{ criadoPor: string; trechoId: string; camada: string | null }> = {}) => ({
  id, faixas, criadoPor: EU, trechoId: "t1", camada: null as string | null, ...extra,
});

describe("faixasCruzam", () => {
  it("há faixa em comum", () => {
    expect(faixasCruzam(["faixa_1", "faixa_2"], ["faixa_2", "faixa_3"])).toBe(true);
  });
  it("conjuntos disjuntos ou vazios não cruzam", () => {
    expect(faixasCruzam(["faixa_1"], ["faixa_2"])).toBe(false);
    expect(faixasCruzam([], ["faixa_2"])).toBe(false);
    expect(faixasCruzam([], [])).toBe(false);
  });
});

describe("unirFaixas", () => {
  it("inclui a faixa da descarga, sem repetir, na ordem da lista", () => {
    expect(unirFaixas(["faixa_2"], "faixa_1")).toEqual(["faixa_1", "faixa_2"]);
    expect(unirFaixas(["faixa_2", "faixa_2", "faixa_1"], "faixa_1")).toEqual(["faixa_1", "faixa_2"]);
  });
  it("ignora valor fora da lista", () => {
    expect(unirFaixas(["faixa_z"], "central")).toEqual(["central"]);
  });
});

describe("candidatasPorFaixa", () => {
  it("duas faixas em paralelo: cada descarga vê só a aplicação da sua faixa", () => {
    const abertas = [ap("a1", ["faixa_1"]), ap("a2", ["faixa_2"])];
    expect(candidatasPorFaixa(abertas, "faixa_1").map((a) => a.id)).toEqual(["a1"]);
    expect(candidatasPorFaixa(abertas, "faixa_2").map((a) => a.id)).toEqual(["a2"]);
  });
  it("passada larga (duas faixas): as duas faixas apontam para a mesma aplicação", () => {
    const abertas = [ap("larga", ["faixa_1", "faixa_2"])];
    expect(candidatasPorFaixa(abertas, "faixa_1")).toHaveLength(1);
    expect(candidatasPorFaixa(abertas, "faixa_2")).toHaveLength(1);
    expect(candidatasPorFaixa(abertas, "faixa_3")).toHaveLength(0);
  });
  it("mais de uma candidata: devolve todas, para a lista curta", () => {
    const abertas = [ap("a1", ["faixa_1"]), ap("a2", ["faixa_1", "faixa_3"])];
    expect(candidatasPorFaixa(abertas, "faixa_1")).toHaveLength(2);
  });
  it("aplicação antiga (sem faixas) continua sendo candidata em qualquer faixa", () => {
    expect(candidatasPorFaixa([ap("velha", [])], "faixa_3")).toHaveLength(1);
    expect(candidatasPorFaixa([{ ...ap("v", []), faixas: undefined }], "faixa_3")).toHaveLength(1);
  });
});

describe("avisosSobreposicao", () => {
  const ctx = { usuarioId: EU, trechoId: "t1", faixas: ["faixa_1", "faixa_2"] };
  it("outro apontador, mesmo trecho e faixa em comum: avisa", () => {
    const o = ap("o1", ["faixa_2"], { criadoPor: OUTRO });
    expect(avisosSobreposicao([o], ctx).map((a) => a.id)).toEqual(["o1"]);
  });
  it("a aberta do próprio apontador nunca avisa", () => {
    expect(avisosSobreposicao([ap("meu", ["faixa_1"])], ctx)).toEqual([]);
  });
  it("outro trecho ou faixas disjuntas: não avisa", () => {
    expect(avisosSobreposicao([ap("o1", ["faixa_1"], { criadoPor: OUTRO, trechoId: "t2" })], ctx)).toEqual([]);
    expect(avisosSobreposicao([ap("o2", ["faixa_3"], { criadoPor: OUTRO })], ctx)).toEqual([]);
  });
  it("camada diferente não avisa; camada desconhecida de um lado avisa por precaução", () => {
    const o = ap("o1", ["faixa_1"], { criadoPor: OUTRO, camada: "base" });
    expect(avisosSobreposicao([o], { ...ctx, camada: "capa" })).toEqual([]);
    expect(avisosSobreposicao([o], { ...ctx, camada: "base" })).toHaveLength(1);
    expect(avisosSobreposicao([o], ctx)).toHaveLength(1);
  });
  it("aplicação antiga de outro apontador (sem faixas) não avisa", () => {
    expect(avisosSobreposicao([ap("v", [], { criadoPor: OUTRO })], ctx)).toEqual([]);
  });
});
