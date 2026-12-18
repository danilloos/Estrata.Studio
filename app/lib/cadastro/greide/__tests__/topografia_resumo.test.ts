import { describe, it, expect } from "vitest";
import { csvTopografia, nomeArquivoTopografia, resumoACada100m } from "../topografia_resumo";

const p = (km: number, cota = 100) => ({ km, cota });

describe("resumoACada100m", () => {
  it("pega o ponto real mais próximo de cada múltiplo de 100 m, sem inventar cota", () => {
    const pontos = [p(20.0, 1), p(20.04, 2), p(20.09, 3), p(20.13, 4), p(20.2, 5)];
    const r = resumoACada100m(pontos, 20, 20.2);
    expect(r).toEqual([p(20.0, 1), p(20.09, 3), p(20.2, 5)]);
  });

  it("sem ponto a até 50 m do múltiplo, a linha não aparece", () => {
    const r = resumoACada100m([p(20.0), p(20.3)], 20, 20.3);
    expect(r).toEqual([p(20.0), p(20.3)]);
  });

  it("aceita ponto a exatamente 50 m e recusa a 51 m", () => {
    expect(resumoACada100m([p(20.15)], 20.1, 20.1)).toEqual([p(20.15)]);
    expect(resumoACada100m([p(20.151)], 20.1, 20.1)).toEqual([]);
  });

  it("um ponto equidistante de dois múltiplos aparece uma vez só", () => {
    expect(resumoACada100m([p(20.15)], 20, 20.3)).toEqual([p(20.15)]);
  });

  it("lista vazia dá resumo vazio", () => {
    expect(resumoACada100m([], 20, 21)).toEqual([]);
  });

  it("trecho que não começa em múltiplo de 100 m: só múltiplos dentro do trecho", () => {
    const pontos = [p(20.05, 1), p(20.1, 2), p(20.21, 3), p(20.33, 4)];
    const r = resumoACada100m(pontos, 20.05, 20.33);
    expect(r).toEqual([p(20.1, 2), p(20.21, 3), p(20.33, 4)]);
  });

  it("aceita trecho com km inicial maior que o final", () => {
    expect(resumoACada100m([p(20.0), p(20.1)], 20.1, 20.0)).toEqual([p(20.0), p(20.1)]);
  });

  it("não depende da ordem de entrada", () => {
    expect(resumoACada100m([p(20.1, 2), p(20.0, 1)], 20, 20.1)).toEqual([p(20.0, 1), p(20.1, 2)]);
  });

  it("não acumula erro de ponto flutuante em km alto", () => {
    const pontos = Array.from({ length: 31 }, (_, i) => p(Math.round((412.3 + i * 0.1) * 1000) / 1000));
    const r = resumoACada100m(pontos, 412.3, 415.3);
    expect(r).toHaveLength(31);
  });
});

describe("csvTopografia", () => {
  const pontos = [p(20.0, 100.5), p(20.02, 1234.567)];
  const csv = csvTopografia("999BBA0010", pontos);

  it("começa com a marca de ordem de bytes e tem cabeçalho em português", () => {
    expect(csv.charCodeAt(0)).toBe(0xfeff);
    expect(csv.slice(1).split("\r\n")[0]).toBe("Trecho SNV;Km;Cota (m)");
  });

  it("usa ; e vírgula decimal com 3 casas, sem separador de milhar, todas as linhas", () => {
    const linhas = csv.slice(1).trimEnd().split("\r\n");
    expect(linhas).toEqual(["Trecho SNV;Km;Cota (m)", "999BBA0010;20,000;100,500", "999BBA0010;20,020;1234,567"]);
  });
});

describe("nomeArquivoTopografia", () => {
  it("usa o trecho SNV e extensão csv", () => {
    expect(nomeArquivoTopografia("999BBA0010")).toBe("topografia-999BBA0010.csv");
  });
  it("sanitiza caracteres perigosos", () => {
    expect(nomeArquivoTopografia("a/b c")).toBe("topografia-a_b_c.csv");
  });
});
