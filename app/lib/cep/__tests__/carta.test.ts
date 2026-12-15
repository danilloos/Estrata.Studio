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
  fundirLinhas,
  linhasReferencia,
  posicionarRotulos,
  situacaoPonto,
  valoresDistantes,
} from "../carta";

describe("posicionarRotulos — casos reprovados no navegador (r10, 1366 px)", () => {
  const H = 14; // altura medida do texto SVG
  const FAIXA = { min: 12, max: 232 }; // área do gráfico em coordenadas do SVG (altura medida: 220)
  // Posições y das linhas, medidas (getBoundingClientRect) menos o topo da área (716,6 ou 730,6), mais 12.
  // O rótulo é desejado 9 px acima da linha (metade da altura + 2 de folga).
  const CASOS: Record<string, number[]> = {
    "obra 01 (UCL, Lim.sup., Média, Alvo, Lim.inf., LCL)": [37.8, 48.6, 114.3, 122.0, 195.3, 190.9],
    "obra 04 (valor absurdo 150: 4 linhas em 8 px)": [64.2, 120.9, 117.4, 123.1, 125.3, 170.6],
    "obra 05 (UCL = Média = LCL)": [122.0, 48.6, 122.0, 195.3, 122.0],
    "obra 06 (2 pontos)": [37.8, 48.6, 114.3, 195.3, 190.9],
    "obra 10 (3 linhas)": [42.3, 119.8, 197.2],
    "obra 11 (teor com alvo 5,0)": [41.8, 89.0, 114.8, 122.0, 155.0, 187.8],
  };
  const desejadas = (ys: number[]) => ys.map((y) => y - 9);
  const interseccoes = (pos: (number | null)[]) => {
    const v = pos
      .map((p, i) => ({ p, i }))
      .filter((x): x is { p: number; i: number } => x.p !== null)
      .sort((a, b) => a.p - b.p);
    const erros: string[] = [];
    for (let k = 1; k < v.length; k++)
      if (v[k].p - v[k - 1].p < H)
        erros.push(`interseção: rótulo ${v[k - 1].i} × rótulo ${v[k].i} (a ${(v[k].p - v[k - 1].p).toFixed(1)} px, mínimo ${H})`);
    return erros;
  };

  for (const [nome, ys] of Object.entries(CASOS)) {
    it(`${nome}: sem interseção, na ordem, dentro da faixa`, () => {
      const d = desejadas(ys);
      const pos = posicionarRotulos(d, H, FAIXA);
      expect(interseccoes(pos)).toEqual([]);
      const ordemEntrada = d.map((_, i) => i).sort((a, b) => d[a] - d[b] || a - b);
      const ordemSaida = pos.map((_, i) => i).sort((a, b) => pos[a]! - pos[b]! || a - b);
      expect(ordemSaida).toEqual(ordemEntrada);
      for (const p of pos) {
        expect(p).not.toBeNull();
        expect(p!).toBeGreaterThanOrEqual(FAIXA.min + H / 2);
        expect(p!).toBeLessThanOrEqual(FAIXA.max - H / 2);
      }
    });
  }

  // 4ª rodada: os rótulos saíram da área de desenho (calha à direita), então nenhuma linha passa por eles
  // e a regra "só empilha para cima" (3ª rodada) deixou de ter razão: o agrupamento se abre para os dois
  // lados, deslocando o mínimo. Teste da 3ª rodada substituído de propósito.
  it("desloca o mínimo: rótulos colados se abrem para os dois lados em torno do desejado", () => {
    expect(posicionarRotulos([100, 100], H, FAIXA)).toEqual([92, 108]);
    expect(posicionarRotulos([100, 100, 100], H, FAIXA)).toEqual([84, 100, 116]);
    // Dois grupos distantes não se influenciam.
    expect(posicionarRotulos([50, 50, 150], H, FAIXA)).toEqual([42, 58, 150]);
  });
  it("encostado na borda, o agrupamento se desloca inteiro e continua sem interseção", () => {
    expect(posicionarRotulos([12, 12], H, FAIXA)).toEqual([19, 35]);
    expect(posicionarRotulos([232, 232], H, FAIXA)).toEqual([209, 225]);
  });

  it("rótulos que já cabem não se mexem", () => {
    const d = desejadas(CASOS["obra 10 (3 linhas)"]);
    expect(posicionarRotulos(d, H, FAIXA)).toEqual(d);
  });

  it("propriedade: até 6 rótulos quaisquer (inclusive fora da faixa) saem sem interseção, em ordem e dentro da faixa", () => {
    let s = 12345;
    const rnd = () => ((s = (s * 1664525 + 1013904223) % 4294967296) / 4294967296);
    for (let rodada = 0; rodada < 300; rodada++) {
      const n = 1 + Math.floor(rnd() * 6);
      const d = Array.from({ length: n }, () => (rnd() < 0.2 ? Math.round(rnd() * 5) * 40 : -20 + rnd() * 280));
      const pos = posicionarRotulos(d, H, FAIXA);
      expect(interseccoes(pos), JSON.stringify(d)).toEqual([]);
      const ordemEntrada = d.map((_, i) => i).sort((a, b) => d[a] - d[b] || a - b);
      const ordemSaida = pos.map((_, i) => i).sort((a, b) => pos[a]! - pos[b]! || a - b);
      expect(ordemSaida, JSON.stringify(d)).toEqual(ordemEntrada);
      for (const p of pos) {
        expect(p!).toBeGreaterThanOrEqual(FAIXA.min + H / 2 - 1e-9);
        expect(p!).toBeLessThanOrEqual(FAIXA.max - H / 2 + 1e-9);
      }
    }
  });

  it("quando não cabem todos, cede o de menor prioridade (some do gráfico, fica na legenda): nunca sobrepõe", () => {
    const d = Array.from({ length: 20 }, (_, i) => 100 + i); // 20 rótulos em 220 px: cabem 13
    const prioridades = d.map((_, i) => (i === 7 ? 99 : 20 - i));
    const pos = posicionarRotulos(d, H, FAIXA, 2, prioridades);
    expect(interseccoes(pos)).toEqual([]);
    const mostrados = pos.filter((p) => p !== null).length;
    expect(mostrados).toBe(Math.floor((220 + 2) / 16));
    expect(pos[7]).not.toBeNull(); // prioridade máxima nunca cede
    expect(pos[19]).toBeNull(); // a menor cede
  });
});

describe("fundirLinhas — linhas de mesmo valor viram um rótulo só", () => {
  const L = (chave: "lse" | "media" | "alvo" | "ucl" | "lcl" | "lie", valor: number, rotulo: string, curto: string) =>
    ({ chave, valor, rotulo, curto, descricao: rotulo, estilo: "continua" as const });
  it("Média e Alvo no mesmo valor: 'Média e Alvo'", () => {
    const g = fundirLinhas([L("lse", 5.3, "Limite superior", "Lim. sup."), L("media", 5, "Média", "Média"), L("alvo", 5, "Alvo", "Alvo")]);
    expect(g).toHaveLength(2);
    expect(g[1].rotulo).toBe("Média e Alvo");
    expect(g[1].curto).toBe("Média e Alvo");
    expect(g[1].linhas.map((l) => l.chave)).toEqual(["media", "alvo"]);
  });
  it("UCL = Média = LCL (σ = 0): um rótulo com os três nomes curtos", () => {
    const g = fundirLinhas([L("ucl", 99, "Controle superior (UCL)", "UCL"), L("media", 99, "Média", "Média"), L("lcl", 99, "Controle inferior (LCL)", "LCL")]);
    expect(g).toHaveLength(1);
    expect(g[0].rotulo).toBe("UCL, Média e LCL");
    expect(g[0].valor).toBe(99);
  });
  it("valores diferentes não se fundem", () => {
    expect(fundirLinhas([L("ucl", 1, "a", "a"), L("lcl", 0, "b", "b")])).toHaveLength(2);
  });
});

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
  // 4ª rodada (defeito de lógica): antes o alvo SUMIA quando igual à média (nem rótulo, nem legenda).
  // Agora a linha do alvo existe sempre que há alvo; quem junta os rótulos é `fundirLinhas`.
  it("alvo igual à média continua existindo (a legenda precisa dele) e vira 'Média e Alvo' no rótulo", () => {
    const l = linhasReferencia({ spec: { lse: null, lie: null, target: 5 }, media: 5, ucl: 6, lcl: 4 });
    expect(l.map((x) => x.chave)).toContain("alvo");
    const g = fundirLinhas(l);
    expect(g.map((x) => x.rotulo)).toContain("Média e Alvo");
    expect(g.find((x) => x.rotulo === "Média e Alvo")!.valor).toBe(5);
  });
  it("alvo praticamente igual à média (resíduo de ponto flutuante) também funde", () => {
    const g = fundirLinhas(linhasReferencia({ spec: { lse: null, lie: null, target: 99 }, media: 99 + 1e-13, ucl: 100, lcl: 98 }));
    expect(g.map((x) => x.rotulo)).toContain("Média e Alvo");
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

describe("descreverCarta — aviso de poucos resultados", () => {
  const base = { rotuloParametro: "X", unidade: "%", valores: [1, 2], foraControle: 0, foraEspecificacao: 0, distantes: 0, casas: 2 };
  it("repete o aviso na descrição para leitor de tela", () => {
    const t = descreverCarta({ ...base, aviso: "Poucos resultados (2 de 20): limites de controle provisórios." });
    expect(t).toContain("Poucos resultados (2 de 20): limites de controle provisórios.");
  });
  it("sem aviso, nada é acrescentado", () => {
    expect(descreverCarta(base)).not.toContain("Poucos resultados");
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
