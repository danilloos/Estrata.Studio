import { describe, it, expect } from "vitest";
import { lerSuperficieCompleta, type SuperficieEmMemoria } from "@/lib/domain/superficie/fluxo";

// Tudo fictício. P = "N E Z" (LandXML 1.2); F = três ids de P; cada <Surface> tem a sua numeração.
const XML = [
  '<?xml version="1.0"?>',
  '<LandXML xmlns="http://www.landxml.org/schema/LandXML-1.2" version="1.2"><Surfaces>',
  '<Surface name="A"><Definition surfType="TIN"><Pnts>',
  '<P id="1">1000 500 10</P><P id="2">1000 520 11</P><P id="3">1020 500 12</P><P id="4">1020 520 13</P>',
  "</Pnts><Faces>",
  "<F>1 2 3</F><F>2 4 3</F>",
  '<F i="1">1 2 4</F>', // invisível: fora
  "<F>1 2 99</F>", // ponto que não existe
  "<F>1 2</F>", // só dois ids
  "</Faces></Definition></Surface>",
  '<Surface name="B"><Definition surfType="TIN"><Pnts>',
  '<P id="1">2000 600 20</P><P id="2">2000 620 21</P><P id="3">2020 600 22</P><P id="x">abc 1 2</P>',
  "<P id=\"y\">2020 620</P>", // só dois números: inválido
  "</Pnts><Faces>",
  "<F>1 2 3</F><F>1 2 x</F>", // o 3.º vértice é um ponto inválido: sem ponto
  "</Faces></Definition></Surface>",
  "</Surfaces></LandXML>",
].join("\n");

async function* pedacos(texto: string, tamanho: number): AsyncGenerator<string> {
  for (let i = 0; i < texto.length; i += tamanho) yield texto.slice(i, i + tamanho);
}

async function ler(texto: string, tamanho = 1 << 20) {
  const vistas: SuperficieEmMemoria[] = [];
  const contagens = await lerSuperficieCompleta(pedacos(texto, tamanho), (s) => vistas.push({ pontos: s.pontos.slice(), faces: s.faces.slice() }));
  return { vistas, contagens };
}

describe("lerSuperficieCompleta", () => {
  it("entrega cada <Surface> separada, com a própria numeração de pontos", async () => {
    const { vistas, contagens } = await ler(XML);
    expect(vistas).toHaveLength(2);
    expect(Array.from(vistas[0].pontos)).toEqual([1000, 500, 10, 1000, 520, 11, 1020, 500, 12, 1020, 520, 13]);
    expect(Array.from(vistas[0].faces)).toEqual([0, 1, 2, 1, 3, 2]);
    expect(Array.from(vistas[1].pontos)).toEqual([2000, 600, 20, 2000, 620, 21, 2020, 600, 22]);
    expect(Array.from(vistas[1].faces)).toEqual([0, 1, 2]);
    expect(contagens).toEqual({
      superficies: 2,
      pontosLidos: 7,
      pontosInvalidos: 2,
      facesLidas: 7,
      facesInvisiveis: 1,
      facesValidas: 3,
      facesSemPonto: 2,
      facesInvalidas: 1,
    });
  });

  it("dá o mesmo resultado qualquer que seja o tamanho dos pedaços (tag partida no meio)", async () => {
    const base = await ler(XML);
    for (const t of [1, 3, 7, 50]) {
      const r = await ler(XML, t);
      expect(r.contagens).toEqual(base.contagens);
      expect(r.vistas.map((v) => [Array.from(v.pontos), Array.from(v.faces)])).toEqual(base.vistas.map((v) => [Array.from(v.pontos), Array.from(v.faces)]));
    }
  });

  it("não filtra por faixa: todo ponto e toda face visível ficam, longe ou perto", async () => {
    const xml = '<LandXML><Surfaces><Surface name="S"><Definition><Pnts><P id="1">0 0 0</P><P id="2">9000000 900000 5</P><P id="3">1 1 1</P></Pnts><Faces><F>1 2 3</F></Faces></Definition></Surface></Surfaces></LandXML>';
    const { vistas, contagens } = await ler(xml);
    expect(vistas[0].pontos.length).toBe(9);
    expect(contagens.facesValidas).toBe(1);
  });

  it("aceita bytes e id que não é número", async () => {
    const xml = '<LandXML><Surface name="S"><Pnts><P id="A1">1 2 3</P><P id="B2">4 5 6</P><P id="C3">7 8 9</P></Pnts><Faces><F>A1 B2 C3</F></Faces></Surface></LandXML>';
    const vistas: number[][] = [];
    async function* bytes() {
      yield new TextEncoder().encode(xml);
    }
    const c = await lerSuperficieCompleta(bytes(), (s) => vistas.push(Array.from(s.faces)));
    expect(vistas).toEqual([[0, 1, 2]]);
    expect(c.facesValidas).toBe(1);
  });

  it("recusa texto que não fecha a tag além do limite", async () => {
    await expect(lerSuperficieCompleta(pedacos("<LandXML " + "x".repeat(100), 10), () => {}, { limiteTagBytes: 50 })).rejects.toThrow(/tag sem fim/);
  });

  // Aspa aberta e muitos ">" em seguida: a conferência antiga fatiava e contava aspas a cada ">" (custo quadrático).
  it("tag com aspa aberta e 600 mil '>' termina em menos de 2 s com erro de arquivo ilegível", async () => {
    const t0 = Date.now();
    await expect(lerSuperficieCompleta(pedacos('<Surface name="' + ">".repeat(600_000), 1 << 20), () => {}, { limiteTagBytes: 300_000 })).rejects.toThrow(/tag sem fim/);
    expect(Date.now() - t0).toBeLessThan(2000);
  });

  it("tag com aspa aberta e 2 milhões de '>' termina em menos de 2 s com erro de arquivo ilegível", async () => {
    const t0 = Date.now();
    await expect(lerSuperficieCompleta(pedacos('<Surface name="' + ">".repeat(2_000_000), 4 << 20), () => {}, { limiteTagBytes: 1_000_000 })).rejects.toThrow(/tag sem fim/);
    expect(Date.now() - t0).toBeLessThan(2000);
  });

  it("maxPontos: aborta a leitura quando os pontos passam do teto", async () => {
    const xml = '<LandXML><Surface name="S"><Pnts><P id="1">1 2 3</P><P id="2">4 5 6</P><P id="3">7 8 9</P></Pnts></Surface></LandXML>';
    const lidas: number[] = [];
    await expect(lerSuperficieCompleta(pedacos(xml, 1 << 20), (s) => lidas.push(s.pontos.length), { maxPontos: 2 })).rejects.toThrow(/mais de 2 pontos/);
    expect(lidas).toEqual([]); // abortou antes de fechar a <Surface>
    const ok = await lerSuperficieCompleta(pedacos(xml, 1 << 20), () => {}, { maxPontos: 3 });
    expect(ok.pontosLidos).toBe(3);
  });
});

describe("lerSuperficieCompleta: arquivo cortado", () => {
  const cabeca = '<?xml version="1.0"?><LandXML version="1.2"><Surfaces><Surface name="S"><Definition surfType="TIN"><Pnts>';
  const pontos = '<P id="1">1000 500 10</P><P id="2">1000 520 11</P><P id="3">1020 500 12</P>';
  const meio = "</Pnts><Faces><F>1 2 3</F></Faces></Definition></Surface>";
  const cauda = "</Surfaces></LandXML>";

  it("cortado no meio de <Pnts> (no meio de um <P>): erro de arquivo incompleto", async () => {
    for (const t of [1, 7, 1 << 20]) {
      await expect(lerSuperficieCompleta(pedacos(cabeca + pontos + '<P id="4">1020 52', t), () => {})).rejects.toThrow(/incompleto ou cortado/);
    }
  });

  it("cortado depois do último </P>, com a <Surface> ainda aberta: erro", async () => {
    await expect(lerSuperficieCompleta(pedacos(cabeca + pontos, 1 << 20), () => {})).rejects.toThrow(/incompleto ou cortado/);
  });

  it("cortado depois de </Surface>, sem </LandXML>: erro", async () => {
    await expect(lerSuperficieCompleta(pedacos(cabeca + pontos + meio, 1 << 20), () => {})).rejects.toThrow(/incompleto ou cortado/);
    await expect(lerSuperficieCompleta(pedacos(cabeca + pontos + meio + "</Surfaces>", 1 << 20), () => {})).rejects.toThrow(/incompleto ou cortado/);
  });

  it("arquivo íntegro, em qualquer tamanho de pedaço, continua passando", async () => {
    for (const t of [1, 5, 1 << 20]) {
      const lidas: number[] = [];
      const c = await lerSuperficieCompleta(pedacos(cabeca + pontos + meio + cauda + "\n", t), (s) => lidas.push(s.pontos.length));
      expect(c.pontosLidos).toBe(3);
      expect(lidas).toEqual([9]);
    }
  });
});
