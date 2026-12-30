import { describe, it, expect } from "vitest";
import { criarFiltroFaixa, lerSuperficieEmFluxo } from "../topografia-fluxo";

// Superfície fictícia: plano z = 100 + 0,1 N + 0,2 E. P = "N E Z" (LandXML 1.2); F = três ids de P.
const z = (n: number, e: number) => 100 + 0.1 * n + 0.2 * e;
const P = (id: number | string, n: number, e: number) => `<P id="${id}">${n} ${e} ${z(n, e)}</P>`;

function xml(pontos: string[], faces: string[], extra = ""): string {
  return [
    '<?xml version="1.0"?>',
    '<LandXML xmlns="http://www.landxml.org/schema/LandXML-1.2" version="1.2">',
    '<CoordinateSystem desc="UTM > zona 24S" ogcWktCode="PROJCS[&quot;x&quot;]"></CoordinateSystem>',
    '<Surfaces><Surface name="TN">',
    '<Definition surfType="TIN" area2DSurf="1">',
    `<Pnts>${pontos.join("\n")}</Pnts>`,
    `<Faces>${faces.join("\n")}</Faces>`,
    `${extra}</Definition></Surface></Surfaces></LandXML>`,
  ].join("\n");
}

async function* pedacos(texto: string, tamanho: number): AsyncGenerator<string> {
  for (let i = 0; i < texto.length; i += tamanho) yield texto.slice(i, i + tamanho);
}

// Eixo reto de (N 1000, E 500) a (N 1000, E 600).
const EIXO = Array.from({ length: 11 }, (_, k) => ({ n: 1000, e: 500 + k * 10 }));
const tudo = () => true;

const PONTOS = [P(1, 1000, 500), P(2, 1000, 520), P(3, 1020, 500), P(4, 1020, 520), P(5, 1010, 540)];
const FACES = ['<F>1 2 3</F>', '<F>2 4 3</F>', '<F>2 4 5</F>'];

describe("lerSuperficieEmFluxo", () => {
  it("lê pontos e faces e devolve triângulos com N, E e Z", async () => {
    const r = await lerSuperficieEmFluxo(pedacos(xml(PONTOS, FACES), 1_000_000), tudo);
    expect(r.pontosLidos).toBe(5);
    expect(r.facesLidas).toBe(3);
    expect(r.triangulos).toHaveLength(27);
    expect(Array.from(r.triangulos.slice(0, 9))).toEqual([1000, 500, z(1000, 500), 1000, 520, z(1000, 520), 1020, 500, z(1020, 500)]);
  });

  it("dá o mesmo resultado com o XML partido em pedaços de qualquer tamanho (no meio de tag e de número)", async () => {
    const texto = xml(PONTOS, FACES);
    const ref = await lerSuperficieEmFluxo(pedacos(texto, 1_000_000), tudo);
    for (const t of [1, 2, 3, 5, 7, 11, 13, 29, 64]) {
      const r = await lerSuperficieEmFluxo(pedacos(texto, t), tudo);
      expect(r.triangulos, `pedaço de ${t}`).toEqual(ref.triangulos);
      expect(r.pontosLidos).toBe(5);
      expect(r.facesLidas).toBe(3);
    }
  });

  it("parte exatamente dentro de um número e dentro de </P>", async () => {
    const texto = xml([P(1, 1000.125, 500.5), P(2, 1000, 520), P(3, 1020, 500)], ["<F>1 2 3</F>"]);
    const corte = texto.indexOf("1000.125") + 4; // no meio do número
    const corte2 = texto.indexOf("</P>") + 2; // no meio da tag de fechamento
    async function* g() {
      yield texto.slice(0, corte);
      yield texto.slice(corte, corte2);
      yield texto.slice(corte2);
    }
    const r = await lerSuperficieEmFluxo(g(), tudo);
    expect(Array.from(r.triangulos.slice(0, 3))).toEqual([1000.125, 500.5, z(1000.125, 500.5)]);
  });

  it("aceita Buffer com caractere multibyte partido entre pedaços", async () => {
    const texto = xml(PONTOS, FACES, "<!-- açúcar ção -->");
    const buf = Buffer.from(texto, "utf8");
    async function* g() {
      for (let i = 0; i < buf.length; i += 7) yield buf.subarray(i, i + 7);
    }
    const r = await lerSuperficieEmFluxo(g(), tudo);
    expect(r.facesLidas).toBe(3);
    expect(r.triangulos).toHaveLength(27);
  });

  it("face invisível (i=\"1\") fica fora e é contada", async () => {
    const r = await lerSuperficieEmFluxo(
      pedacos(xml(PONTOS, ['<F>1 2 3</F>', '<F i="1">2 4 3</F>', "<F n='0 0 0'>2 4 5</F>"]), 50),
      tudo,
    );
    expect(r.facesLidas).toBe(3);
    expect(r.facesInvisiveis).toBe(1);
    expect(r.triangulos).toHaveLength(18);
  });

  it("filtra pela faixa: só guarda ponto e triângulo perto do eixo", async () => {
    const dentro = criarFiltroFaixa([EIXO], 60);
    const longe = [P(10, 5000, 5000), P(11, 5000, 5020), P(12, 5020, 5000)];
    const r = await lerSuperficieEmFluxo(
      pedacos(xml([...PONTOS, ...longe], [...FACES, "<F>10 11 12</F>", "<F>1 2 10</F>"]), 40),
      dentro,
    );
    expect(r.pontosLidos).toBe(8);
    expect(r.pontosGuardados).toBe(5);
    expect(r.facesLidas).toBe(5);
    expect(r.facesGuardadas).toBe(3);
    expect(r.facesSemPonto).toBe(2);
    expect(r.triangulos).toHaveLength(27);
  });

  it("novo <Surface> reinicia a numeração dos pontos", async () => {
    const parte = (ids: [number, number, number], base: number) =>
      `<Surface name="S${base}"><Definition surfType="TIN"><Pnts>${P(ids[0], base, 500)}${P(ids[1], base, 520)}${P(ids[2], base + 20, 500)}</Pnts><Faces><F>${ids.join(" ")}</F></Faces></Definition></Surface>`;
    const texto = `<LandXML><Surfaces>${parte([1, 2, 3], 1000)}${parte([1, 2, 3], 2000)}</Surfaces></LandXML>`;
    const r = await lerSuperficieEmFluxo(pedacos(texto, 17), tudo);
    expect(r.triangulos).toHaveLength(18);
    expect(r.triangulos[0]).toBe(1000);
    expect(r.triangulos[9]).toBe(2000);
  });

  it("ponto com número inválido é recusado e contado, sem derrubar a leitura", async () => {
    const r = await lerSuperficieEmFluxo(
      pedacos(xml([...PONTOS, '<P id="9">abc 1 2</P>', '<P id="8">1 2</P>'], FACES), 100),
      tudo,
    );
    expect(r.pontosInvalidos).toBe(2);
    expect(r.facesGuardadas).toBe(3);
  });

  it("sinaliza arquivo sem ponto nem face", async () => {
    const r = await lerSuperficieEmFluxo(pedacos("<LandXML><Alignments/></LandXML>", 5), tudo);
    expect(r.pontosLidos).toBe(0);
    expect(r.facesLidas).toBe(0);
    expect(r.triangulos).toHaveLength(0);
  });

  it("recusa texto sem fim de tag que cresce sem limite", async () => {
    async function* g() {
      yield "<P id=\"1\" x=\"";
      for (let i = 0; i < 5; i++) yield "a".repeat(1_000_000);
    }
    await expect(lerSuperficieEmFluxo(g(), tudo, { limiteTagBytes: 2_000_000 })).rejects.toThrow(/tag/i);
  });
});

describe("criarFiltroFaixa", () => {
  const dentro = criarFiltroFaixa([EIXO], 60);
  it("aceita até a faixa (por distância ao segmento, não só ao vértice)", () => {
    expect(dentro(1000, 505)).toBe(true);
    expect(dentro(1059, 555)).toBe(true);
    expect(dentro(1061, 555)).toBe(false);
    expect(dentro(1000, 659)).toBe(true); // além da ponta, dentro da faixa
    expect(dentro(1000, 661)).toBe(false);
    expect(dentro(1000, 441)).toBe(true);
    expect(dentro(1000, 439)).toBe(false);
  });
  it("funciona com o eixo longe da origem e em várias células da grade", () => {
    const eixo = Array.from({ length: 200 }, (_, k) => ({ n: 8_000_000 + k * 25, e: 300_000 + k * 25 }));
    const f = criarFiltroFaixa([eixo], 60);
    expect(f(8_000_000 + 2500, 300_000 + 2500)).toBe(true);
    expect(f(8_000_000 + 2500, 300_000 + 2500 + 100)).toBe(false);
  });
});
