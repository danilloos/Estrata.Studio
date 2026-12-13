import { describe, it, expect } from "vitest";
import { faixaKmTexto, kmTexto, subtituloObra } from "../rotulo";
import type { FaixaEscolha } from "../escolha";

const LINHA: [number, number][] = [[-40, -10], [-40.1, -10.1]];
const faixa = (p: Partial<FaixaEscolha> = {}): FaixaEscolha => ({
  id: "f1", rodovia: "BR-116/BA", km_inicial: 231.89, km_final: 235.1, sentido: "Norte", linha: LINHA, ...p,
});
/** Obra de nome manual: o título não traz tipo, km nem sentido. */
const base = {
  nome: "TH14 · Lote 3", tipo_rotulo: "Acostamento", faixas: [faixa()],
  ponto: null as [number, number] | null, th_principal: null as string | null,
};

describe("subtituloObra — título automático (T-211)", () => {
  it("tipo, km e sentido já estão no título: sobra a rodovia", () => {
    const o = { ...base, nome: "TH14 · Acostamento · km 231,89–235,10 · Norte" };
    expect(subtituloObra(o)).toBe("BR-116/BA");
  });

  it("obra pontual com principal do TH diferente do próprio tipo", () => {
    const o = {
      ...base, nome: "TH20 · Passarela · km 288,23", tipo_rotulo: "Passarela", th_principal: "Duplicação",
      faixas: [faixa({ km_inicial: 288.23, km_final: 288.23, sentido: null })],
    };
    expect(subtituloObra(o)).toBe("BR-116/BA · principal do TH: Duplicação");
  });

  it("a principal igual ao tipo da obra não se repete", () => {
    const o = { ...base, nome: "TH14 · Acostamento · km 231,89–235,10 · Norte", th_principal: "Acostamento" };
    expect(subtituloObra(o)).toBe("BR-116/BA");
  });

  it("obra sem tipo: a principal já é o bloco de tipo do título e não se repete", () => {
    const o = { ...base, nome: "TH20 · Duplicação · km 231,89–235,10 · Norte", tipo_rotulo: null, th_principal: "Duplicação" };
    expect(subtituloObra(o)).toBe("BR-116/BA");
  });

  it("km do título com 3 casas não esconde um km de 2 casas", () => {
    const o = {
      ...base, nome: "TH01 · Passarela · km 26,155", tipo_rotulo: "Passarela",
      faixas: [faixa({ km_inicial: 26.15, km_final: 26.15, sentido: null })],
    };
    expect(subtituloObra(o)).toBe("BR-116/BA km 26,15");
  });

  it("várias faixas: (+N) depois da rodovia", () => {
    const o = {
      ...base, nome: "TH14 · Acostamento · km 231,89–235,10 · Norte",
      faixas: [faixa(), faixa({ id: "f2" }), faixa({ id: "f3" })],
    };
    expect(subtituloObra(o)).toBe("BR-116/BA (+2)");
  });

  it("faixa sem linha e obra sem ponto: sem localização", () => {
    const o = { ...base, nome: "TH14 · Acostamento · km 231,89–235,10 · Norte", faixas: [faixa({ linha: null })] };
    expect(subtituloObra(o)).toBe("BR-116/BA · sem localização");
  });
});

describe("subtituloObra — o que o título não diz (nome manual, obra sem TH na malha)", () => {
  it("tipo, rodovia, intervalo de km e sentido", () => {
    expect(subtituloObra(base)).toBe("Acostamento · BR-116/BA km 231,89–235,10 · sentido Norte");
  });

  it("obra pontual (km inicial = final) mostra um só km", () => {
    const o = { ...base, tipo_rotulo: "Retorno", faixas: [faixa({ km_inicial: 369.78, km_final: 369.78, sentido: null })] };
    expect(subtituloObra(o)).toBe("Retorno · BR-116/BA km 369,78");
  });

  it("sem tipo omite o bloco do tipo", () => {
    expect(subtituloObra({ ...base, tipo_rotulo: null })).toBe("BR-116/BA km 231,89–235,10 · sentido Norte");
  });

  it("sem sentido (null ou em branco) omite o bloco do sentido", () => {
    expect(subtituloObra({ ...base, faixas: [faixa({ sentido: null })] })).toBe("Acostamento · BR-116/BA km 231,89–235,10");
    expect(subtituloObra({ ...base, faixas: [faixa({ sentido: "  " })] })).toBe("Acostamento · BR-116/BA km 231,89–235,10");
  });

  it("sentido é impresso como gravado", () => {
    expect(subtituloObra({ ...base, faixas: [faixa({ sentido: "Norte; Sul" })] })).toBe(
      "Acostamento · BR-116/BA km 231,89–235,10 · sentido Norte; Sul",
    );
  });

  it("várias faixas: a primeira + (+N) logo após o km, antes do sentido", () => {
    const o = { ...base, faixas: [faixa(), faixa({ id: "f2" }), faixa({ id: "f3" })] };
    expect(subtituloObra(o)).toBe("Acostamento · BR-116/BA km 231,89–235,10 (+2) · sentido Norte");
  });

  it("principal do TH vem por último", () => {
    expect(subtituloObra({ ...base, th_principal: "Duplicação" })).toBe(
      "Acostamento · BR-116/BA km 231,89–235,10 · sentido Norte · principal do TH: Duplicação",
    );
  });

  it("sem faixas, com ponto: localização por ponto", () => {
    expect(subtituloObra({ ...base, faixas: [], ponto: [-40, -10] })).toBe("Acostamento · localização por ponto");
    expect(subtituloObra({ ...base, tipo_rotulo: null, faixas: [], ponto: [-40, -10] })).toBe("localização por ponto");
  });

  it("sem faixas e sem ponto: sem localização", () => {
    expect(subtituloObra({ ...base, faixas: [] })).toBe("Acostamento · sem localização");
    expect(subtituloObra({ ...base, tipo_rotulo: null, faixas: [] })).toBe("sem localização");
  });

  it("faixa sem linha e obra sem ponto: texto da faixa + sem localização", () => {
    expect(subtituloObra({ ...base, faixas: [faixa({ linha: null })] })).toBe(
      "Acostamento · BR-116/BA km 231,89–235,10 · sentido Norte · sem localização",
    );
  });
});

describe("kmTexto — paridade com obra_km_texto (SQL, caso C248)", () => {
  it("2 casas, vírgula; 3ª casa só quando não é zero; sem separador de milhar", () => {
    expect([26, 26.15, 26.155, 0.5, 1234.5].map(kmTexto).join(" | ")).toBe("26,00 | 26,15 | 26,155 | 0,50 | 1234,50");
  });
});

describe("faixaKmTexto", () => {
  const f = { rodovia: "BR-116/BA", km_inicial: 231.89, km_final: 235.1 };

  it("faixa com extensão: rodovia km ini–fim, meia-risca", () => {
    expect(faixaKmTexto(f)).toBe("BR-116/BA km 231,89–235,10");
  });

  it("faixa pontual: um km só", () => {
    expect(faixaKmTexto({ rodovia: "BR-116/BA", km_inicial: 369.78, km_final: 369.78 })).toBe("BR-116/BA km 369,78");
  });

  it("título que já traz o km: só a rodovia", () => {
    expect(faixaKmTexto(f, "TH14 · Acostamento · km 231,89–235,10 · Norte")).toBe("BR-116/BA");
    expect(faixaKmTexto(f, "TH14 · Lote 3")).toBe("BR-116/BA km 231,89–235,10");
  });

});
