/**
 * Geometria CALCULADA da carta (calha de rótulos à direita). Estes testes verificam o que o cálculo
 * promete (posição das linhas, caixa prevista de cada rótulo, pontos da série); o navegador ainda
 * precisa confirmar que o texto real cabe na caixa prevista (largura estimada por caractere).
 * Séries: os 11 casos semeados no r10b (valores e especificações do `seed*.sql`).
 */
import { describe, it, expect } from "vitest";
import { dominioEixoY, fundirLinhas, linhasReferencia } from "../carta";
import { calcularLayout, LARGURA_MIN_PLOT, type LayoutCarta, type Retangulo } from "../layout";
import { limitesControle } from "../stats";

const GC = { lse: 101, lie: 97, target: 99 };
const SEM = { lse: null, lie: null, target: null };
const o09 = Array.from({ length: 100 }, (_, k) => {
  const i = k + 50;
  return Math.round((98 + ((i * 7) % 25) / 10) * 100) / 100;
});
const SERIES: Record<string, { v: number[]; spec: { lse: number | null; lie: number | null; target: number | null } }> = {
  o01: { v: [98, 98.4, 98.9, 99.1, 99.3, 99, 99.6, 99.8, 100.5, 99.2, 98.7, 100], spec: GC },
  o02: { v: [99.0, 99.1, 99.3, 99.2, 99.0], spec: GC },
  o03: { v: [98.6, 99.0, 99.2, 98.9, 99.4, 99.1, 99.5, 98.8, 99.3, 102.5], spec: GC },
  o04: { v: [98.8, 99.0, 99.2, 99.1, 98.9, 99.3, 99.0, 99.2, 98.9, 150], spec: GC },
  o05: { v: [99, 99, 99, 99, 99], spec: GC },
  o06: { v: [98.5, 99.5], spec: GC },
  o09: { v: o09, spec: GC },
  o10: { v: [5.1, 4.9, 5.0, 5.2, 4.8, 5.05], spec: SEM },
  o11: { v: [5.0, 5.1, 4.9, 5.05, 5.2, 4.95], spec: { lse: 5.3, lie: 4.7, target: 5.0 } },
  o12: { v: [...Array.from({ length: 29 }, (_, i) => (i % 2 === 0 ? 98.95 : 99.05)), 100], spec: GC },
  o13: { v: [98.8, 99.2, 99.0, 98.9, 99.1], spec: GC },
};

const fmt = (v: number) => `${v.toFixed(2).replace(".", ",")}%`;
const MARGEM = { top: 12, right: 12, bottom: 8, left: 4 };

function montar(v: number[], spec: { lse: number | null; lie: number | null; target: number | null }, largura: number): LayoutCarta {
  const media = v.reduce((a, b) => a + b, 0) / v.length;
  const desvio = Math.sqrt(v.reduce((a, x) => a + (x - media) ** 2, 0) / (v.length - 1));
  const lc = limitesControle(media, desvio);
  const grupos = fundirLinhas(linhasReferencia({ spec, media, ucl: lc.ucl, lcl: lc.lcl }));
  const eixo = dominioEixoY(v, grupos.map((g) => g.valor));
  return calcularLayout({
    largura, altura: 288, margem: MARGEM, larguraEixoY: 56, alturaEixoX: 48, eixo, grupos, valores: v, formatar: fmt,
  });
}

const cruza = (a: Retangulo, b: Retangulo) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
/** Segmento horizontal [x0,x1] em y atravessa o retângulo? */
const linhaAtravessa = (l: { y: number; x0: number; x1: number }, r: Retangulo) =>
  l.y >= r.y && l.y <= r.y + r.h && l.x0 < r.x + r.w && r.x < l.x1;
/** Segmento qualquer atravessa o retângulo? (amostragem fina: 400 pontos) */
const segmentoAtravessa = (a: { x: number; y: number }, b: { x: number; y: number }, r: Retangulo) => {
  for (let t = 0; t <= 400; t++) {
    const x = a.x + ((b.x - a.x) * t) / 400;
    const y = a.y + ((b.y - a.y) * t) / 400;
    if (x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h) return true;
  }
  return false;
};

/** As três propriedades do critério de aceite + limites da área. Devolve a lista de violações. */
function violacoes(L: LayoutCarta, largura: number, altura = 288): string[] {
  const erros: string[] = [];
  const caixas = L.rotulos.flatMap((r, i) => (r ? [{ i, c: r.caixa }] : []));
  for (let a = 0; a < caixas.length; a++)
    for (let b = a + 1; b < caixas.length; b++)
      if (cruza(caixas[a].c, caixas[b].c)) erros.push(`caixas ${caixas[a].i} e ${caixas[b].i} se cruzam`);
  for (const { i, c } of caixas) {
    L.linhas.forEach((l, k) => linhaAtravessa(l, c) && erros.push(`linha ${k} (${l.chave}) atravessa a caixa do rótulo ${i}`));
    for (let k = 1; k < L.serie.length; k++)
      if (segmentoAtravessa(L.serie[k - 1], L.serie[k], c)) erros.push(`série (segmento ${k}) cruza a caixa do rótulo ${i}`);
    for (const p of L.serie) if (p.x + 7 >= c.x) erros.push(`ponto da série (raio 7) toca a caixa do rótulo ${i}`);
    if (c.x < L.plot.x1) erros.push(`rótulo ${i} está dentro da área de desenho`);
    if (c.x + c.w > largura || c.y < L.plot.y0 - 1e-9 || c.y + c.h > L.plot.y1 + 1e-9) erros.push(`rótulo ${i} fora da área (${JSON.stringify(c)})`);
  }
  if (L.modo !== "nenhum" && L.plot.x1 - L.plot.x0 < LARGURA_MIN_PLOT) erros.push("área de desenho esmagada");
  if (L.plot.x1 - L.plot.x0 <= 0 || altura <= 0) erros.push("área de desenho sem largura");
  return erros;
}

describe("calcularLayout — 11 séries do r10b x 3 larguras de gráfico", () => {
  for (const [nome, s] of Object.entries(SERIES)) {
    for (const largura of [306, 684, 1100]) {
      it(`${nome} a ${largura} px: nenhuma linha nem a série passa por rótulo; caixas separadas`, () => {
        const L = montar(s.v, s.spec, largura);
        expect(violacoes(L, largura)).toEqual([]);
        // Linhas terminam na borda da área de desenho.
        for (const l of L.linhas) expect(l.x1).toBe(L.plot.x1);
      });
    }
  }

  it("o rótulo mostra o valor por extenso no modo longo e só o nome curto no modo curto", () => {
    const longo = montar(SERIES.o01.v, SERIES.o01.spec, 1100);
    expect(longo.modo).toBe("longo");
    expect(longo.rotulos.map((r) => r!.texto)).toContain("Limite superior 101,00%");
    const curto = montar(SERIES.o01.v, SERIES.o01.spec, 306);
    expect(curto.modo).toBe("curto");
    expect(curto.rotulos.map((r) => r!.texto)).toContain("Lim. sup.");
  });

  it("Média = Alvo: um rótulo 'Média e Alvo' (e as duas linhas existem)", () => {
    const L = montar(SERIES.o13.v, SERIES.o13.spec, 1100);
    expect(L.rotulos.map((r) => r!.texto).some((t) => t.startsWith("Média e Alvo"))).toBe(true);
    expect(L.linhas.map((l) => l.chave)).toEqual(expect.arrayContaining(["media", "alvo"]));
  });

  it("rótulo afastado da linha é marcado como deslocado (guia); o que fica no lugar não é", () => {
    const L = montar(SERIES.o04.v, SERIES.o04.spec, 1100);
    expect(L.rotulos.some((r) => r!.deslocado)).toBe(true);
    for (const r of L.rotulos) expect(r!.deslocado).toBe(Math.abs(r!.yCentro - r!.yLinha) > 1);
  });

  it("ordem dos rótulos de cima para baixo = ordem das linhas", () => {
    const L = montar(SERIES.o04.v, SERIES.o04.spec, 1100);
    const rs = [...L.rotulos].sort((a, b) => a!.yLinha - b!.yLinha || a!.grupo - b!.grupo);
    for (let k = 1; k < rs.length; k++) expect(rs[k]!.yCentro).toBeGreaterThan(rs[k - 1]!.yCentro);
  });
});

describe("calcularLayout — regra de largura: o que cede quando falta espaço", () => {
  it("gráfico largo (>= 480): rótulo longo; estreito: curto; muito estreito: nenhum rótulo, sem calha, linhas só com traço", () => {
    expect(montar(SERIES.o01.v, SERIES.o01.spec, 700).modo).toBe("longo");
    expect(montar(SERIES.o01.v, SERIES.o01.spec, 479).modo).toBe("curto");
    const n = montar(SERIES.o01.v, SERIES.o01.spec, 260);
    expect(n.modo).toBe("nenhum");
    expect(n.calha).toBe(0);
    expect(n.rotulos.every((r) => r === null)).toBe(true);
    expect(n.linhas.length).toBeGreaterThan(0);
    expect(n.plot.x1 - n.plot.x0).toBeGreaterThan(LARGURA_MIN_PLOT);
  });
  it("se nem o rótulo curto deixa a área de desenho com o mínimo, os rótulos vão só para a legenda", () => {
    // Largura em que o curto esmagaria a área: o resultado tem de ser 'nenhum', nunca uma área menor que o mínimo.
    for (let w = 150; w <= 520; w += 10) {
      const L = montar(SERIES.o05.v, SERIES.o05.spec, w);
      if (L.modo !== "nenhum") expect(L.plot.x1 - L.plot.x0).toBeGreaterThanOrEqual(LARGURA_MIN_PLOT);
      else expect(L.calha).toBe(0);
    }
  });
});

describe("calcularLayout — propriedade em conjuntos aleatórios", () => {
  it("300 séries e larguras aleatórias: as três propriedades valem", () => {
    let s = 987654;
    const rnd = () => ((s = (s * 1664525 + 1013904223) % 4294967296) / 4294967296);
    for (let rodada = 0; rodada < 300; rodada++) {
      const n = 2 + Math.floor(rnd() * 40);
      const base = 5 + rnd() * 100;
      const dispersao = rnd() < 0.2 ? 0 : rnd() * 3;
      const v = Array.from({ length: n }, () => base + (rnd() - 0.5) * dispersao + (rnd() < 0.05 ? rnd() * 50 : 0));
      const spec = rnd() < 0.3 ? SEM : { lse: base + rnd() * 3, lie: rnd() < 0.2 ? null : base - rnd() * 3, target: rnd() < 0.5 ? base : null };
      const largura = 200 + Math.floor(rnd() * 1000);
      const L = montar(v, spec, largura);
      expect(violacoes(L, largura), JSON.stringify({ v, spec, largura })).toEqual([]);
    }
  });
});
