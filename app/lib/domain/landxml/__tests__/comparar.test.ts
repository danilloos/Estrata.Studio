import { describe, it, expect } from "vitest";
import { resumirComparacao, paraCsv } from "../comparar";
import type { LinhaComparacao } from "../comparar";

const L = (alinhamento: string, estaca: number, distanciaM: number | null, aceito = true): LinhaComparacao => ({
  alinhamento,
  estaca,
  distanciaM,
  aceito,
});

describe("resumirComparacao", () => {
  it("lista vazia", () => {
    const r = resumirComparacao([], 15);
    expect(r.porAlinhamento).toEqual([]);
    expect(r.total).toMatchObject({ quantidade: 0, aceitos: 0, recusados: 0, media: null, mediana: null, maxima: null, trechos: [] });
  });

  it("média, mediana ímpar e máxima", () => {
    const r = resumirComparacao([L("BR-999", 0, 1), L("BR-999", 20, 2), L("BR-999", 40, 6)], 15);
    expect(r.total.quantidade).toBe(3);
    expect(r.total.media).toBe(3);
    expect(r.total.mediana).toBe(2);
    expect(r.total.maxima).toBe(6);
  });

  it("mediana par", () => {
    const r = resumirComparacao([L("BR-999", 0, 1), L("BR-999", 20, 2), L("BR-999", 40, 4), L("BR-999", 60, 10)], 15);
    expect(r.total.mediana).toBe(3);
  });

  it("conta aceitos e recusados", () => {
    const r = resumirComparacao([L("A", 0, 1), L("A", 20, 20, false), L("A", 40, null, false)], 15);
    expect(r.total).toMatchObject({ quantidade: 3, aceitos: 1, recusados: 2 });
  });

  it("distância nula não entra na estatística, mas conta na quantidade", () => {
    const r = resumirComparacao([L("A", 0, 2), L("A", 20, null, false), L("A", 40, 4)], 15);
    expect(r.total.quantidade).toBe(3);
    expect(r.total.media).toBe(3);
    expect(r.total.mediana).toBe(3);
    expect(r.total.maxima).toBe(4);
  });

  it("só distâncias nulas: estatística nula", () => {
    const r = resumirComparacao([L("A", 0, null, false)], 15);
    expect(r.total).toMatchObject({ quantidade: 1, media: null, mediana: null, maxima: null });
  });

  it("separa por alinhamento, na ordem de aparição", () => {
    const r = resumirComparacao([L("B", 0, 1), L("A", 0, 3), L("B", 20, 3)], 15);
    expect(r.porAlinhamento.map((a) => a.alinhamento)).toEqual(["B", "A"]);
    expect(r.porAlinhamento[0].media).toBe(2);
    expect(r.porAlinhamento[1].quantidade).toBe(1);
  });

  it("nenhum trecho acima do limite", () => {
    const r = resumirComparacao([L("A", 0, 1), L("A", 20, 15)], 15);
    expect(r.total.trechos).toEqual([]);
  });

  it("um trecho contínuo acima do limite", () => {
    const r = resumirComparacao(
      [L("A", 0, 1), L("A", 20, 16), L("A", 40, 20), L("A", 60, 17), L("A", 80, 2)],
      15,
    );
    expect(r.porAlinhamento[0].trechos).toEqual([
      { alinhamento: "A", estacaInicial: 20, estacaFinal: 60, comprimentoM: 40, distanciaMaximaM: 20 },
    ]);
  });

  it("dois trechos separados", () => {
    const r = resumirComparacao(
      [L("A", 0, 30), L("A", 20, 1), L("A", 40, 16), L("A", 60, 18), L("A", 80, 1)],
      15,
    );
    expect(r.total.trechos).toEqual([
      { alinhamento: "A", estacaInicial: 0, estacaFinal: 0, comprimentoM: 0, distanciaMaximaM: 30 },
      { alinhamento: "A", estacaInicial: 40, estacaFinal: 60, comprimentoM: 20, distanciaMaximaM: 18 },
    ]);
  });

  it("tudo acima do limite vira um trecho só", () => {
    const r = resumirComparacao([L("A", 0, 20), L("A", 20, 25), L("A", 40, 30)], 15);
    expect(r.total.trechos).toEqual([
      { alinhamento: "A", estacaInicial: 0, estacaFinal: 40, comprimentoM: 40, distanciaMaximaM: 30 },
    ]);
  });

  it("trecho não atravessa alinhamentos diferentes", () => {
    const r = resumirComparacao([L("A", 0, 20), L("B", 20, 20)], 15);
    expect(r.total.trechos).toHaveLength(2);
  });

  it("ordena as linhas por estaca antes de agrupar", () => {
    const r = resumirComparacao([L("A", 40, 20), L("A", 0, 1), L("A", 20, 20)], 15);
    expect(r.total.trechos).toEqual([
      { alinhamento: "A", estacaInicial: 20, estacaFinal: 40, comprimentoM: 20, distanciaMaximaM: 20 },
    ]);
  });

  it("linha recusada com distância nula interrompe o trecho", () => {
    const r = resumirComparacao([L("A", 0, 20), L("A", 20, null, false), L("A", 40, 20)], 15);
    expect(r.total.trechos).toHaveLength(2);
  });
});

describe("paraCsv", () => {
  it("cabeçalho em português, ; e vírgula decimal, uma linha por ponto", () => {
    const csv = paraCsv([L("BR-999", 20, 1.5), L("BR-999", 40, 20.25, false), L("BR-999", 60, null, false)]);
    const linhas = csv.split("\n");
    expect(linhas[0]).toBe("alinhamento;estaca_m;distancia_m;situacao");
    expect(linhas[1]).toBe("BR-999;20,000;1,500;aceito");
    expect(linhas[2]).toBe("BR-999;40,000;20,250;recusado");
    expect(linhas[3]).toBe("BR-999;60,000;;recusado");
    expect(linhas).toHaveLength(4);
  });

  it("escapa texto com ; aspas e quebra de linha", () => {
    const csv = paraCsv([L('Ramal; "norte"', 0, 1)]);
    expect(csv.split("\n")[1]).toBe('"Ramal; ""norte""";0,000;1,000;aceito');
  });

  it("lista vazia só tem o cabeçalho", () => {
    expect(paraCsv([])).toBe("alinhamento;estaca_m;distancia_m;situacao");
  });

  it("sem separador de milhar", () => {
    expect(paraCsv([L("A", 12345.5, 1)]).split("\n")[1]).toBe("A;12345,500;1,000;aceito");
  });
});
