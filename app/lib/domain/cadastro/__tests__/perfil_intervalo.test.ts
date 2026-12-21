import { describe, it, expect } from "vitest";
import type { MarcoSnv } from "../km";
import {
  KM_PADRAO,
  LIMITE_KM_CONSULTA,
  conversorSnvParaMarco,
  coberturaPorTrecho,
  faixasCorteAterro,
  lerDiferenca,
  lerKm,
  limitesDaCobertura,
  passosDoEixoMinimo,
  posicionarRotulos,
  linhasDaTabela,
  montarIntervalo,
  projetoNoKm,
  rotuloEixoCota,
  validarIntervalo,
} from "../perfil_intervalo";

// Rodovia inventada: trecho A cobre os marcos 10 a 12 (km SNV 100 a 102); trecho B os marcos 12,5 a 13 (km SNV 0 a 0,5).
const MARCOS: MarcoSnv[] = [
  { kmConc: 10, kmSnv: 100, trechoSnv: "A" },
  { kmConc: 11, kmSnv: 101, trechoSnv: "A" },
  { kmConc: 12, kmSnv: 102, trechoSnv: "A" },
  { kmConc: 12.5, kmSnv: 0, trechoSnv: "B" },
  { kmConc: 13, kmSnv: 0.5, trechoSnv: "B" },
  { kmConc: 14, kmSnv: null, trechoSnv: null },
];
const LIM = { min: 10, max: 13 };
const LONGO = { min: 0, max: 200 };

describe("lerKm", () => {
  it("aceita vírgula e ponto decimais; recusa vazio e texto", () => {
    expect(lerKm("20,5")).toBe(20.5);
    expect(lerKm(" 20.25 ")).toBe(20.25);
    expect(lerKm("7")).toBe(7);
    expect(lerKm("")).toBeNull();
    expect(lerKm("abc")).toBeNull();
    expect(lerKm("1,2,3")).toBeNull();
    expect(lerKm("-3")).toBeNull();
    expect(lerKm(undefined)).toBeNull();
  });
});

describe("validarIntervalo", () => {
  it("os dois vazios: abre nos primeiros 10 km dos marcos, ou em tudo se for menor", () => {
    expect(validarIntervalo(undefined, "", LIM)).toEqual({ ok: true, de: 10, ate: 13, padrao: true });
    expect(validarIntervalo("", "", LONGO)).toEqual({ ok: true, de: 0, ate: 10, padrao: true });
  });
  it("o limite por consulta é 30 km; 30 passa e mais que 30 pede intervalo menor", () => {
    expect(LIMITE_KM_CONSULTA).toBe(30);
    expect(KM_PADRAO).toBe(10);
    expect(validarIntervalo("10", "40", LONGO)).toEqual({ ok: true, de: 10, ate: 40, padrao: false });
    expect(validarIntervalo("10", "40,5", LONGO)).toEqual({ ok: false, erro: "Escolha um intervalo de até 30 km." });
    expect(validarIntervalo("0", "100", LONGO)).toEqual({ ok: false, erro: "Escolha um intervalo de até 30 km." });
  });
  it("só um preenchido: pede os dois", () => {
    const r = validarIntervalo("10,5", "", LIM);
    expect(r).toEqual({ ok: false, erro: "Informe os dois km: o inicial e o final." });
  });
  it("valor que não é número", () => {
    const r = validarIntervalo("dez", "12", LIM);
    expect(r.ok).toBe(false);
  });
  it("de precisa ser menor que até", () => {
    expect(validarIntervalo("12", "12", LIM)).toMatchObject({ ok: false, erro: "O km inicial precisa ser menor que o km final." });
    expect(validarIntervalo("12,5", "11", LIM).ok).toBe(false);
  });
  it("dentro do que existe: fora dos limites recusa, nas bordas aceita", () => {
    expect(validarIntervalo("9", "12", LIM)).toMatchObject({ ok: false });
    expect(validarIntervalo("10", "13,5", LIM)).toMatchObject({ ok: false });
    const r = validarIntervalo("10", "13", LIM);
    expect(r).toEqual({ ok: true, de: 10, ate: 13, padrao: false });
  });
  it("a frase de fora do alcance diz de onde a onde vão os marcos, em pt-BR", () => {
    const r = validarIntervalo("1", "2", LIM);
    expect(r).toEqual({ ok: false, erro: "Km fora do que existe. Os marcos vão de 10,000 a 13,000." });
  });
});

describe("cobertura e conversão", () => {
  it("cobertura por trecho na ordem dada, só com marco completo", () => {
    expect(coberturaPorTrecho(MARCOS, ["B", "A", "Z"])).toEqual([
      { trecho: "B", kmConcIni: 12.5, kmConcFim: 13 },
      { trecho: "A", kmConcIni: 10, kmConcFim: 12 },
    ]);
    expect(limitesDaCobertura(coberturaPorTrecho(MARCOS, ["A", "B"]))).toEqual({ min: 10, max: 13 });
    expect(limitesDaCobertura([])).toBeNull();
  });
  it("km SNV vira km do marco por interpolação; fora do alcance, nulo", () => {
    const conv = conversorSnvParaMarco(MARCOS, "A");
    expect(conv(100)).toBe(10);
    expect(conv(100.5)).toBe(10.5);
    expect(conv(102)).toBe(12);
    expect(conv(99)).toBeNull();
    expect(conv(103)).toBeNull();
    expect(conversorSnvParaMarco(MARCOS, "B")(0.25)).toBe(12.75);
    expect(conversorSnvParaMarco(MARCOS, "nada")(1)).toBeNull();
  });
});

describe("montarIntervalo", () => {
  const ponto = (km: number, cota: number) => ({ km, cota, comp_curva_m: 0, rampa_entrada_pct: null, rampa_saida_pct: null });
  const base = {
    marcos: MARCOS,
    trechos: [
      {
        trecho: "A",
        kmSnvIni: 100,
        kmSnvFim: 102,
        topografia: [{ km: 100, cota: 50 }, { km: 100.5, cota: 51 }, { km: 101.5, cota: 52 }],
        planejado: [ponto(100, 50.5), ponto(101.5, 51.5)],
        obras: [{ kmInicial: 100.4, kmFinal: 100.6, nome: "Ponte X", tipo: "ponte", extensaoM: 200 }],
        marcosFora: [{ kmSnv: 101, kmMarcoUsado: 11, kmMarcoFora: 11.0005, cotaFora: 50 }],
        topografiaDesatualizados: 2,
      },
      { trecho: "B", kmSnvIni: 0, kmSnvFim: 0.5, topografia: [{ km: 0.25, cota: 60 }], planejado: [], topografiaDesatualizados: 1 },
    ],
  };
  it("converte para km do marco e corta no intervalo", () => {
    const r = montarIntervalo({ ...base, de: 10.2, ate: 12.8, datums: ["elipsoidal"] });
    expect(r.terreno.map((p) => p.km)).toEqual([10.5, 11.5, 12.75]);
    expect(r.terreno[0]).toMatchObject({ trecho: "A", kmSnv: 100.5, cota: 51 });
    expect(r.projeto.map((p) => p.km)).toEqual([11.5]);
    expect(r.projeto[0]).toMatchObject({ trecho: "A", kmSnv: 101.5 });
    expect(r.trechos.map((t) => t.trecho)).toEqual(["A", "B"]);
    expect(r.datums).toEqual(["elipsoidal"]);
    expect(r.terrenoDesatualizados).toBe(3);
  });
  it("obra é cortada no intervalo; obra fora some; marco de fora só dentro do intervalo", () => {
    const r = montarIntervalo({ ...base, de: 10.45, ate: 12 });
    expect(r.obras).toHaveLength(1);
    expect(r.obras[0]).toMatchObject({ kmInicial: 10.45, kmFinal: 10.6, nome: "Ponte X" });
    expect(r.marcosFora).toHaveLength(1);
    const fora = montarIntervalo({ ...base, de: 11.2, ate: 12 });
    expect(fora.obras).toHaveLength(0);
    expect(fora.marcosFora).toHaveLength(0);
  });
});

describe("corte e aterro", () => {
  const projeto = [{ km: 0, cota: 10 }, { km: 0.4, cota: 12 }];
  it("projeto no km: interpolado, e nulo fora do projeto ou com um ponto só", () => {
    expect(projetoNoKm(projeto, 0.2)).toBeCloseTo(11, 9);
    expect(projetoNoKm(projeto, 0.5)).toBeNull();
    expect(projetoNoKm([{ km: 0, cota: 10 }], 0)).toBeNull();
  });
  it("projeto de trechos SNV diferentes com vão maior que 0,2 km não é ligado; no mesmo trecho, sim", () => {
    const dois = [{ km: 0, cota: 10, trecho: "A" }, { km: 1, cota: 12, trecho: "B" }];
    expect(projetoNoKm(dois, 0.5)).toBeNull();
    const perto = [{ km: 0, cota: 10, trecho: "A" }, { km: 0.1, cota: 11, trecho: "B" }];
    expect(projetoNoKm(perto, 0.05)).toBeCloseTo(10.5, 9);
    const mesmo = [{ km: 0, cota: 10, trecho: "A" }, { km: 1, cota: 12, trecho: "A" }];
    expect(projetoNoKm(mesmo, 0.5)).toBeCloseTo(11, 9);
  });
  it("diferença: terreno acima é corte, abaixo é aterro, quase igual é no greide", () => {
    expect(lerDiferenca(12, 11)).toEqual({ diferenca: 1, leitura: "corte" });
    expect(lerDiferenca(10.5, 11)).toEqual({ diferenca: -0.5, leitura: "aterro" });
    expect(lerDiferenca(11.001, 11)).toEqual({ diferenca: 0, leitura: "no greide" });
  });
  it("linhas da tabela: sem projeto no km, só terreno", () => {
    const l = linhasDaTabela([{ km: 0.2, cota: 12 }, { km: 0.6, cota: 9 }], projeto);
    expect(l[0]).toMatchObject({ km: 0.2, terreno: 12, projeto: 11, leitura: "corte" });
    expect(l[1]).toEqual({ km: 0.6, terreno: 9, projeto: null, diferenca: null, leitura: null });
  });
  it("faixa de corte quando o terreno está acima, só onde há projeto", () => {
    const terreno = [{ km: -0.1, cota: 20 }, { km: 0, cota: 11 }, { km: 0.2, cota: 12 }, { km: 0.4, cota: 13 }, { km: 0.5, cota: 20 }];
    const f = faixasCorteAterro(terreno, projeto);
    expect(f).toHaveLength(1);
    expect(f[0].tipo).toBe("corte");
    expect(f[0].pontos.map((p) => p.km)).toEqual([0, 0.2, 0.4]);
  });
  it("troca de corte para aterro no cruzamento exato das linhas", () => {
    const terreno = [{ km: 0, cota: 11 }, { km: 0.2, cota: 10 }]; // projeto vai de 10 a 11 em 0,2: diferença +1 e -1
    const f = faixasCorteAterro(terreno, projeto);
    expect(f.map((x) => x.tipo)).toEqual(["corte", "aterro"]);
    expect(f[0].pontos.at(-1)?.km).toBeCloseTo(0.1, 9);
    expect(f[1].pontos[0].km).toBeCloseTo(0.1, 9);
    expect(f[0].pontos.at(-1)?.terreno).toBeCloseTo(f[0].pontos.at(-1)?.projeto ?? NaN, 9);
  });
  it("quebra a faixa onde o vão do terreno passa de 200 m e nos km excluídos", () => {
    const longo = [{ km: 0, cota: 10 }, { km: 1, cota: 10 }];
    const terreno = [{ km: 0, cota: 12 }, { km: 0.1, cota: 12 }, { km: 0.5, cota: 12 }, { km: 0.6, cota: 12 }];
    expect(faixasCorteAterro(terreno, longo)).toHaveLength(2);
    const t2 = [{ km: 0, cota: 12 }, { km: 0.1, cota: 12 }, { km: 0.2, cota: 12 }, { km: 0.3, cota: 12 }];
    expect(faixasCorteAterro(t2, longo, (km) => km > 0.15 && km < 0.25)).toHaveLength(1);
  });
  it("sem projeto, sem faixa", () => {
    expect(faixasCorteAterro([{ km: 0, cota: 1 }, { km: 0.1, cota: 1 }], [])).toEqual([]);
  });
});

describe("rótulo do eixo de cota", () => {
  it("só elipsoidal ganha 'altitude elipsoidal'; outro valor aparece como gravado; sem datum, só Cota", () => {
    expect(rotuloEixoCota(["elipsoidal"])).toBe("Cota (m), altitude elipsoidal");
    expect(rotuloEixoCota(["Elipsoidal", "elipsoidal"])).toBe("Cota (m), altitude elipsoidal");
    expect(rotuloEixoCota(["ortométrica"])).toBe("Cota (m), ortométrica");
    expect(rotuloEixoCota(["elipsoidal", "ortométrica"])).toBe("Cota (m), elipsoidal / ortométrica");
    expect(rotuloEixoCota([])).toBe("Cota (m)");
    expect(rotuloEixoCota(["  "])).toBe("Cota (m)");
  });
});

describe("posicionarRotulos", () => {
  const lim = { xMin: 0, xMax: 300 };
  it("o rótulo ativo vence o vizinho que colide; o outro some", () => {
    const r = posicionarRotulos([{ centro: 100, largura: 80, ativo: false }, { centro: 140, largura: 100, ativo: true }], lim);
    expect(r.map((x) => x.visivel)).toEqual([false, true]);
  });
  it("sem ativo, fica o primeiro e some o que colide; o que não colide fica", () => {
    const r = posicionarRotulos(
      [{ centro: 60, largura: 80, ativo: false }, { centro: 100, largura: 80, ativo: false }, { centro: 250, largura: 60, ativo: false }],
      lim,
    );
    expect(r.map((x) => x.visivel)).toEqual([true, false, true]);
  });
  it("prende o rótulo dentro da área e esconde o que não cabe nela", () => {
    const r = posicionarRotulos([{ centro: 290, largura: 80, ativo: false }, { centro: 10, largura: 500, ativo: false }], lim);
    expect(r[0]).toEqual({ visivel: true, x: 260 });
    expect(r[1].visivel).toBe(false);
  });
});

describe("passosDoEixoMinimo", () => {
  it("garante o mínimo de marcas quando o passo redondo deixaria só uma", () => {
    expect(passosDoEixoMinimo(423.85, 429.35, 2, 3).length).toBeGreaterThanOrEqual(3);
  });
});
