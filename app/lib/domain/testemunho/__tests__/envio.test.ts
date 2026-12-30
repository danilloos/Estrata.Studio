import { describe, it, expect } from "vitest";
import { agruparPorCaixa, listaDeLetras, localDoTestemunho, motivoSemEnviar, numeroDaCaixa } from "../envio";

describe("numeroDaCaixa", () => {
  it("lê o número gravado pelo banco; texto antigo sem número fica de fora", () => {
    expect(numeroDaCaixa("Caixa 12")).toBe(12);
    expect(numeroDaCaixa("Caixa L")).toBeNull();
  });
});

describe("agruparPorCaixa", () => {
  it("ordena pelas caixas em número (2 antes de 10) e, dentro delas, pelo código", () => {
    const r = agruparPorCaixa([
      { codigo: "CPA-0003", caixa: "Caixa 10" },
      { codigo: "CPA-0002", caixa: "Caixa 2" },
      { codigo: "CPA-0001", caixa: "Caixa 2" },
      { codigo: "CPA-0009", caixa: "Caixa L" },
    ]);
    expect(r.map((g) => [g.caixa, g.itens.map((i) => i.codigo)])).toEqual([
      ["Caixa 2", ["CPA-0001", "CPA-0002"]],
      ["Caixa 10", ["CPA-0003"]],
      ["Caixa L", ["CPA-0009"]],
    ]);
  });
});

describe("listaDeLetras", () => {
  it("junta as letras em ordem", () => {
    expect(listaDeLetras(["B", "A"])).toBe("A e B");
    expect(listaDeLetras(["A"])).toBe("A");
    expect(listaDeLetras(["C", "A", "B"])).toBe("A, B e C");
  });
});

describe("localDoTestemunho", () => {
  it("monta rodovia, km, sentido e faixa por extenso e pula o que falta", () => {
    expect(localDoTestemunho({ rodovia: "BR-999/BA", km: 410.05, sentido: "crescente", faixa: "faixa_1" })).toBe("BR-999/BA, km 410+050, crescente, faixa 1");
    expect(localDoTestemunho({ rodovia: null, km: 0, sentido: null, faixa: null })).toBe("km 0+000");
    expect(localDoTestemunho({ rodovia: null, km: null, sentido: null, faixa: null })).toBe("Local não informado");
  });
});

describe("motivoSemEnviar", () => {
  it("só o testemunho extraído e com camada vai; os outros dizem o que falta", () => {
    expect(motivoSemEnviar({ extraidoEm: "2026-01-15T12:00:00Z", letras: ["A"] })).toBeNull();
    expect(motivoSemEnviar({ extraidoEm: null, letras: ["A"] })).toMatch(/marque como extraído/i);
    expect(motivoSemEnviar({ extraidoEm: "2026-01-15T12:00:00Z", letras: [] })).toMatch(/cadastre as camadas/i);
  });
});
