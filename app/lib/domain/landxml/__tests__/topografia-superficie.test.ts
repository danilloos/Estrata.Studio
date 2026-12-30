import { describe, it, expect } from "vitest";
import type { Alinhamento, DadosLandXml } from "../index";
import { pontosDeCotaPorSuperficie } from "../topografia";

// Reta de 100 m para o leste a partir de (N 1000, E 500). Dados fictícios (BR-999).
function reta(nome: string): Alinhamento {
  return {
    nome,
    comprimento: 100,
    estacaInicial: 0,
    elementos: [
      { tipo: "reta", inicio: { norte: 1000, leste: 500 }, fim: { norte: 1000, leste: 600 }, comprimento: 100, estacaInicial: 0 },
    ],
    perfisTerreno: [],
    greides: [],
    erro: null,
    avisos: [],
  };
}
const dados = (...als: Alinhamento[]): DadosLandXml => ({
  versao: "1.2",
  unidadeLinear: "meter",
  sistemaCoordenadas: null,
  alinhamentos: als,
  avisos: [],
});

describe("pontosDeCotaPorSuperficie", () => {
  it("gera ponto a cada 20 m mais o fim, com a cota da função recebida", () => {
    const r = pontosDeCotaPorSuperficie(dados(reta("BR-999")), (_n, e) => 100 + (e - 500) / 10);
    expect(r.origem).toBe("superficie");
    expect(r.pontos.map((p) => p.estaca)).toEqual([0, 20, 40, 60, 80, 100]);
    expect(r.pontos[1]).toEqual({ alinhamento: "BR-999", estaca: 20, n: 1000, e: 520, cota: 102 });
    expect(r.resumo).toEqual([{ alinhamento: "BR-999", gerados: 6, pulados: 0 }]);
    expect(r.avisos).toEqual([]);
  });

  it("ponto sem cota é pulado e contado", () => {
    const r = pontosDeCotaPorSuperficie(dados(reta("BR-999")), (_n, e) => (e > 540 && e < 590 ? null : 50), { passoM: 20 });
    expect(r.pontos.map((p) => p.estaca)).toEqual([0, 20, 40, 100]);
    expect(r.resumo).toEqual([{ alinhamento: "BR-999", gerados: 4, pulados: 2 }]);
  });

  it("arredonda a cota em 3 casas e respeita passo próprio", () => {
    const r = pontosDeCotaPorSuperficie(dados(reta("BR-999")), () => 10.123456, { passoM: 50 });
    expect(r.pontos.map((p) => p.estaca)).toEqual([0, 50, 100]);
    expect(r.pontos[0].cota).toBe(10.123);
  });

  it("passo inválido não gera ponto e avisa; alinhamento com erro entra nos avisos", () => {
    const a = pontosDeCotaPorSuperficie(dados(reta("BR-999")), () => 1, { passoM: 0 });
    expect(a.pontos).toEqual([]);
    expect(a.avisos[0]).toContain("Passo inválido");
    const b = pontosDeCotaPorSuperficie(dados({ ...reta("BR-999"), erro: "espiral não suportada", elementos: [] }), () => 1);
    expect(b.pontos).toEqual([]);
    expect(b.avisos[0]).toContain("espiral não suportada");
  });

  it("processa todos os alinhamentos numa lista só, na ordem", () => {
    const r = pontosDeCotaPorSuperficie(dados(reta("A"), reta("B")), () => 5);
    expect(r.pontos).toHaveLength(12);
    expect(r.pontos[0].alinhamento).toBe("A");
    expect(r.pontos[6].alinhamento).toBe("B");
    expect(r.resumo.map((x) => x.alinhamento)).toEqual(["A", "B"]);
  });
});
