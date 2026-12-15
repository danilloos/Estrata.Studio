/**
 * Testes da parte pura da carta de controle: domínio do eixo vertical, linhas de referência,
 * posição dos rótulos, situação de cada ponto e descrição em texto.
 */
import { describe, it, expect } from "vitest";
import {
  afastarRotulos,
  dataLocalExibicao,
  descreverCarta,
  dominioEixoY,
  linhasReferencia,
  situacaoPonto,
  valoresDistantes,
} from "../carta";

const REFS_GC = { lse: 101, lie: 97, ucl: 101.5, lcl: 96.5, media: 99.25, alvo: 99 };

function contem(d: { min: number; max: number }, v: number) {
  return d.min < v && v < d.max;
}

describe("dominioEixoY", () => {
  it("inclui todos os pontos e todas as linhas, com folga nas duas pontas", () => {
    const d = dominioEixoY([98.5, 99, 99.5, 100], [97, 101, 96.5, 101.5, 99.25, 99]);
    for (const v of [98.5, 100, 97, 101, 96.5, 101.5, 99.25, 99]) expect(contem(d, v)).toBe(true);
  });

  it("linhas longe dos pontos entram no eixo (queixa original: linha fora da área)", () => {
    // Pontos em 5,0..5,1; limites de especificação em 4,7 e 5,3 e controle bem mais largo.
    const d = dominioEixoY([5.0, 5.05, 5.1], [4.7, 5.3, 4.2, 5.9, 5.05]);
    expect(d.min).toBeLessThan(4.2);
    expect(d.max).toBeGreaterThan(5.9);
  });

  it("só limite superior (inferior nulo): não quebra e inclui o superior", () => {
    const d = dominioEixoY([4.8, 5.0], [5.3, null, 5.4, 4.6, 4.9]);
    expect(contem(d, 5.3)).toBe(true);
    expect(contem(d, 4.6)).toBe(true);
    expect(Number.isFinite(d.min) && Number.isFinite(d.max)).toBe(true);
  });

  it("só limite inferior", () => {
    const d = dominioEixoY([98, 99], [97, undefined, 100, 96]);
    expect(contem(d, 97)).toBe(true);
    expect(contem(d, 100)).toBe(true);
  });

  it("limites iguais (lse = lie): uma linha só, eixo com amplitude positiva", () => {
    const d = dominioEixoY([5, 5], [5, 5]);
    expect(d.max).toBeGreaterThan(d.min);
    expect(contem(d, 5)).toBe(true);
  });

  it("todos os pontos iguais e sem linhas: amplitude zero ganha folga e ponto fica dentro", () => {
    const d = dominioEixoY([99, 99, 99], []);
    expect(d.max - d.min).toBeGreaterThan(0);
    expect(contem(d, 99)).toBe(true);
  });

  it("todos os pontos iguais a zero", () => {
    const d = dominioEixoY([0, 0], []);
    expect(d.max).toBeGreaterThan(d.min);
    expect(contem(d, 0)).toBe(true);
  });

  it("um ponto só", () => {
    const d = dominioEixoY([98.2], [97, 101]);
    expect(contem(d, 98.2)).toBe(true);
    expect(contem(d, 97)).toBe(true);
    expect(contem(d, 101)).toBe(true);
  });

  it("nenhum ponto e nenhuma linha: eixo padrão válido (sem NaN)", () => {
    const d = dominioEixoY([], []);
    expect(d.max).toBeGreaterThan(d.min);
    expect(d.ticks.length).toBeGreaterThanOrEqual(2);
  });

  it("só linhas, sem pontos", () => {
    const d = dominioEixoY([], [97, 101]);
    expect(contem(d, 97)).toBe(true);
    expect(contem(d, 101)).toBe(true);
  });

  it("valor absurdo isolado fica no eixo (nada é escondido)", () => {
    const d = dominioEixoY([99, 99.2, 98.8, 99.1, 130], [97, 101]);
    expect(contem(d, 130)).toBe(true);
    expect(contem(d, 97)).toBe(true);
  });

  it("ignora NaN e Infinity em vez de contaminar o eixo", () => {
    const d = dominioEixoY([98, Number.NaN, 99, Infinity], [Number.NaN, 97]);
    expect(Number.isFinite(d.min) && Number.isFinite(d.max)).toBe(true);
    expect(contem(d, 99)).toBe(true);
  });

  it("valores negativos", () => {
    const d = dominioEixoY([-3, -1], [-4, 0]);
    expect(contem(d, -4)).toBe(true);
    expect(contem(d, 0)).toBe(true);
  });

  it("marcas: crescentes, dentro do eixo, ao menos duas, sem resíduo de ponto flutuante", () => {
    for (const [vals, refs] of [
      [[98.5, 99, 99.5], [97, 101]],
      [[5.0, 5.1], [4.7, 5.3]],
      [[0.001, 0.002], []],
      [[1200, 1500], [1000, 1800]],
    ] as [number[], number[]][]) {
      const d = dominioEixoY(vals, refs);
      expect(d.ticks.length).toBeGreaterThanOrEqual(2);
      expect(d.ticks.length).toBeLessThanOrEqual(9);
      for (let i = 0; i < d.ticks.length; i++) {
        expect(d.ticks[i]).toBeGreaterThanOrEqual(d.min);
        expect(d.ticks[i]).toBeLessThanOrEqual(d.max);
        if (i > 0) expect(d.ticks[i]).toBeGreaterThan(d.ticks[i - 1]);
        expect(String(d.ticks[i]).length).toBeLessThan(12);
      }
    }
  });

  it("casas decimais sobem quando a amplitude é pequena", () => {
    expect(dominioEixoY([98, 101], []).casas).toBe(2);
    expect(dominioEixoY([5.001, 5.004], []).casas).toBeGreaterThanOrEqual(3);
  });
});

describe("valoresDistantes", () => {
  it("aponta o valor absurdo isolado pelo índice", () => {
    expect(valoresDistantes([99, 99.2, 98.8, 99.1, 98.9, 130])).toEqual([5]);
  });
  it("série comum não aponta ninguém", () => {
    expect(valoresDistantes([98.5, 99, 99.5, 100, 98.8])).toEqual([]);
  });
  it("série com amplitude zero, vazia ou de um ponto: ninguém", () => {
    expect(valoresDistantes([99, 99, 99])).toEqual([]);
    expect(valoresDistantes([])).toEqual([]);
    expect(valoresDistantes([99])).toEqual([]);
  });
});

describe("situacaoPonto", () => {
  const spec = { lse: 101, lie: 97 };
  it("dentro", () => expect(situacaoPonto(99, spec, 101.5, 96.5)).toBe("dentro"));
  it("fora só do controle", () => expect(situacaoPonto(101.2, { lse: 103, lie: 97 }, 101, 96.5)).toBe("fora_controle"));
  it("fora só da especificação", () => expect(situacaoPonto(101.2, spec, 105, 90)).toBe("fora_especificacao"));
  it("fora dos dois", () => expect(situacaoPonto(110, spec, 105, 90)).toBe("fora_ambos"));
  it("limites nulos não reprovam", () => {
    expect(situacaoPonto(5, { lse: null, lie: null }, 6, 4)).toBe("dentro");
    expect(situacaoPonto(5.4, { lse: 5.3, lie: null }, 6, 4)).toBe("fora_especificacao");
    expect(situacaoPonto(4.0, { lse: null, lie: 4.2 }, 6, 3)).toBe("fora_especificacao");
  });
  it("no limite exato é dentro", () => expect(situacaoPonto(101, spec, 101, 97)).toBe("dentro"));
});

describe("linhasReferencia", () => {
  it("devolve, na ordem de cima para baixo, todas as linhas existentes com rótulo e estilo", () => {
    const l = linhasReferencia({ spec: { lse: 101, lie: 97, target: 99 }, media: 99.25, ucl: 101.5, lcl: 96.5 });
    expect(l.map((x) => x.chave)).toEqual(["ucl", "lse", "media", "alvo", "lie", "lcl"]);
    expect(l.find((x) => x.chave === "lse")).toMatchObject({ rotulo: "Limite superior", valor: 101 });
    expect(l.find((x) => x.chave === "lie")).toMatchObject({ rotulo: "Limite inferior", valor: 97 });
    expect(l.find((x) => x.chave === "media")).toMatchObject({ rotulo: "Média", estilo: "pontilhada" });
    expect(l.find((x) => x.chave === "ucl")!.estilo).toBe("tracejada");
    expect(l.find((x) => x.chave === "lse")!.estilo).toBe("continua");
    expect(new Set(l.map((x) => x.estilo)).size).toBeGreaterThanOrEqual(3);
  });
  it("só limite superior: sem linha de limite inferior", () => {
    const l = linhasReferencia({ spec: { lse: 5.3, lie: null, target: null }, media: 5, ucl: 5.4, lcl: 4.6 });
    expect(l.map((x) => x.chave)).toEqual(["ucl", "lse", "media", "lcl"]);
  });
  it("alvo igual à média não repete a linha", () => {
    const l = linhasReferencia({ spec: { lse: null, lie: null, target: 5 }, media: 5, ucl: 6, lcl: 4 });
    expect(l.map((x) => x.chave)).not.toContain("alvo");
  });
  it("todo rótulo tem descrição por extenso para a legenda", () => {
    for (const x of linhasReferencia({ spec: { lse: 101, lie: 97, target: 99 }, media: 99.25, ucl: 101.5, lcl: 96.5 })) {
      expect(x.descricao.length).toBeGreaterThan(x.rotulo.length - 1);
      expect(x.curto.length).toBeGreaterThan(0);
    }
  });
});

describe("afastarRotulos", () => {
  const sobrepoe = (p: number[], gap: number) => {
    const o = [...p].sort((a, b) => a - b);
    return o.some((v, i) => i > 0 && v - o[i - 1] < gap - 1e-9);
  };
  it("mantém posições que já cabem", () => {
    expect(afastarRotulos([10, 50, 100], 14, 0, 200)).toEqual([10, 50, 100]);
  });
  it("afasta rótulos que se sobrepõem e preserva a ordem de entrada", () => {
    const entrada = [100, 102, 104, 50];
    const saida = afastarRotulos(entrada, 14, 0, 200);
    expect(sobrepoe(saida, 14)).toBe(false);
    expect(saida[3]).toBe(50);
    expect(saida[0]).toBeLessThan(saida[1]);
    expect(saida[1]).toBeLessThan(saida[2]);
  });
  it("posições idênticas (σ = 0: média = UCL = LCL)", () => {
    const saida = afastarRotulos([80, 80, 80], 14, 0, 200);
    expect(sobrepoe(saida, 14)).toBe(false);
  });
  it("respeita os limites da área mesmo quando empurrado para a borda", () => {
    const saida = afastarRotulos([2, 3, 4, 5], 14, 0, 100);
    expect(Math.min(...saida)).toBeGreaterThanOrEqual(0);
    expect(Math.max(...saida)).toBeLessThanOrEqual(100);
    expect(sobrepoe(saida, 14)).toBe(false);
    const baixo = afastarRotulos([98, 99, 100], 14, 0, 100);
    expect(Math.max(...baixo)).toBeLessThanOrEqual(100);
    expect(sobrepoe(baixo, 14)).toBe(false);
  });
  it("vazio e um só", () => {
    expect(afastarRotulos([], 14, 0, 100)).toEqual([]);
    expect(afastarRotulos([40], 14, 0, 100)).toEqual([40]);
  });
});

describe("dataLocalExibicao", () => {
  it("usa o dia no fuso de Brasília, não o dia em UTC", () => {
    // 01:30 UTC de 02/08 ainda é 22:30 de 01/08 em Brasília.
    expect(dataLocalExibicao("2026-08-02T01:30:00+00:00")).toBe("01/08/2026");
    expect(dataLocalExibicao("2026-08-02T15:00:00Z")).toBe("02/08/2026");
  });
  it("aceita Date (conexão do dono devolve Date) e texto com o mesmo resultado", () => {
    const iso = "2026-08-02T01:30:00.000Z";
    expect(dataLocalExibicao(new Date(iso))).toBe(dataLocalExibicao(iso));
  });
  it("data pura (sem hora) fica como está", () => {
    expect(dataLocalExibicao("2026-08-02")).toBe("02/08/2026");
  });
  it("lixo devolve traço, nunca 'Invalid Date'", () => {
    expect(dataLocalExibicao("não é data")).toBe("—");
    expect(dataLocalExibicao(null)).toBe("—");
  });
});

describe("descreverCarta", () => {
  it("resume quantidade, faixa e pontos fora, para leitor de tela", () => {
    const t = descreverCarta({
      rotuloParametro: "Grau de compactação",
      unidade: "%",
      valores: [98.5, 99, 99.5, 102],
      foraControle: 0,
      foraEspecificacao: 1,
      distantes: 0,
      casas: 2,
    });
    expect(t).toContain("Grau de compactação");
    expect(t).toContain("4 resultados");
    expect(t).toContain("98,50%");
    expect(t).toContain("102,00%");
    expect(t).toContain("1 fora da especificação");
  });
  it("sem nenhum fora, diz que todos estão dentro", () => {
    const t = descreverCarta({
      rotuloParametro: "Teor de betume", unidade: "%", valores: [5, 5.1], foraControle: 0, foraEspecificacao: 0, distantes: 0, casas: 2,
    });
    expect(t).toContain("todos dentro");
  });
  it("avisa de valor muito distante e usa singular", () => {
    const t = descreverCarta({
      rotuloParametro: "X", unidade: "mm", valores: [1, 2, 300], foraControle: 0, foraEspecificacao: 0, distantes: 1, casas: 1,
    });
    expect(t).toContain("1 valor muito distante dos demais");
    expect(t).toContain("1,0 mm");
  });
});
