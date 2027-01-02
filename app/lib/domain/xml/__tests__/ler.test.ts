import { describe, expect, it } from "vitest";
import { decodificarEntidades, filho, filhos, lerXml } from "../ler";

describe("lerXml (leitor compartilhado)", () => {
  it("lê elementos, atributos, texto e ignora prefixo de namespace", () => {
    const raiz = lerXml(
      `<?xml version="1.0" encoding="UTF-8"?><!-- nota --><a:raiz xmlns:a="x" id='1'><a:item n="2">um &amp; dois</a:item><vazio/></a:raiz>`,
    );
    expect(raiz.nome).toBe("raiz");
    expect(raiz.attrs.id).toBe("1");
    expect(filhos(raiz, "item")).toHaveLength(1);
    expect(filho(raiz, "item")?.texto).toBe("um & dois");
    expect(filho(raiz, "item")?.attrs.n).toBe("2");
    expect(filho(raiz, "vazio")?.filhos).toEqual([]);
  });

  it("aceita '>' dentro de aspas de atributo", () => {
    const raiz = lerXml(`<r wkt="A > B" outro='x>y'><f/></r>`);
    expect(raiz.attrs.wkt).toBe("A > B");
    expect(raiz.attrs.outro).toBe("x>y");
    expect(raiz.filhos).toHaveLength(1);
  });

  it("por padrão pula o DOCTYPE (comportamento do LandXML)", () => {
    const raiz = lerXml(`<!DOCTYPE r><r><f>1</f></r>`);
    expect(filho(raiz, "f")?.texto).toBe("1");
  });

  it("com recusarDoctype, recusa DOCTYPE e declaração de entidade", () => {
    const hostil = `<?xml version="1.0"?><!DOCTYPE r [<!ENTITY x "aaaa">]><r>&x;</r>`;
    expect(() => lerXml(hostil, { recusarDoctype: true })).toThrow(/DOCTYPE/);
  });

  it("não expande entidade desconhecida e não quebra com referência numérica fora da faixa", () => {
    expect(decodificarEntidades("&x;")).toBe("&x;");
    expect(decodificarEntidades("&#1114112;")).toBe("&#1114112;");
    expect(decodificarEntidades("&#x41;&#66;")).toBe("AB");
  });

  it("recusa profundidade acima do limite", () => {
    const fundo = "<a>".repeat(60) + "</a>".repeat(60);
    expect(() => lerXml(fundo, { profundidadeMaxima: 50 })).toThrow(/profundidade/);
    expect(lerXml(fundo, { profundidadeMaxima: 60 }).nome).toBe("a");
  });

  it("recusa XML malformado com frase clara", () => {
    expect(() => lerXml(`<a><b></a>`)).toThrow(/malformado/);
    expect(() => lerXml(`<a>`)).toThrow(/malformado/);
    expect(() => lerXml(``)).toThrow(/malformado/);
    expect(() => lerXml(`<a><1></a>`)).toThrow(/malformado/);
    expect(() => lerXml(`<a b="x`)).toThrow(/malformado/);
  });

  it("atributos: nome de 1 MB sem valor entre aspas não trava (tempo linear)", () => {
    const hostil = `<NFe ${"b".repeat(1_000_000)}=x></NFe>`;
    const t0 = Date.now();
    lerXml(hostil);
    expect(Date.now() - t0).toBeLessThan(1000);
  });

  it("atributos: palavra solta e espaço em volta do '=' não atrapalham", () => {
    const raiz = lerXml(`<r solto outro = 'a&amp;b' x:y="2"  />`);
    expect(raiz.attrs).toEqual({ outro: "a&b", y: "2" });
  });

  it("não trava com 1 MB de aspas abertas (tempo linear)", () => {
    const lixo = `<a "`.repeat(250_000);
    const t0 = Date.now();
    expect(() => lerXml(lixo)).toThrow(/malformado/);
    expect(Date.now() - t0).toBeLessThan(2000);
  });
});
