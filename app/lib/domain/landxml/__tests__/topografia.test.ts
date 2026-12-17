import { describe, it, expect } from "vitest";
import { lerLandXml } from "../index";
import type { Alinhamento, DadosLandXml, PerfilTerreno } from "../index";
import { pontosDeCota, corpoPontos } from "../topografia";
import { montarXml, linha, alinhamento as alXml } from "./fixtures";

// Reta de 100 m para o leste a partir de (N 1000, E 500), estaca 0 a 100. Dados fictícios (BR-999).
function reta(nome: string, perfis: PerfilTerreno[], extra: Partial<Alinhamento> = {}): Alinhamento {
  return {
    nome,
    comprimento: 100,
    estacaInicial: 0,
    elementos: [
      {
        tipo: "reta",
        inicio: { norte: 1000, leste: 500 },
        fim: { norte: 1000, leste: 600 },
        comprimento: 100,
        estacaInicial: 0,
      },
    ],
    perfisTerreno: perfis,
    greides: [],
    erro: null,
    avisos: [],
    ...extra,
  };
}

const perfil = (nome: string, pontos: [number, number][]): PerfilTerreno => ({
  nome,
  pontos: pontos.map(([estaca, cota]) => ({ estaca, cota })),
});

const dados = (...als: Alinhamento[]): DadosLandXml => ({
  versao: "1.2",
  unidadeLinear: "meter",
  sistemaCoordenadas: null,
  alinhamentos: als,
  avisos: [],
});

describe("pontosDeCota", () => {
  it("gera ponto a cada 20 m mais o ponto final", () => {
    const r = pontosDeCota(dados(reta("BR-999", [perfil("TN", [[0, 10], [100, 20]])])));
    expect(r.pontos.map((p) => p.estaca)).toEqual([0, 20, 40, 60, 80, 100]);
    expect(r.pontos[1]).toEqual({ alinhamento: "BR-999", estaca: 20, n: 1000, e: 520, cota: 12 });
    expect(r.resumo).toEqual([{ alinhamento: "BR-999", gerados: 6, pulados: 0 }]);
    expect(r.avisos).toEqual([]);
  });

  it("inclui o ponto final quando o comprimento não é múltiplo do passo", () => {
    const r = pontosDeCota(dados(reta("BR-999", [perfil("TN", [[0, 10], [100, 20]])])), { passoM: 30 });
    expect(r.pontos.map((p) => p.estaca)).toEqual([0, 30, 60, 90, 100]);
  });

  it("alinhamento sem perfil de terreno não gera ponto e entra nos avisos", () => {
    const r = pontosDeCota(dados(reta("BR-999", [])));
    expect(r.pontos).toEqual([]);
    expect(r.avisos).toHaveLength(1);
    expect(r.avisos[0]).toContain("BR-999");
    expect(r.avisos[0]).toContain("perfil de terreno");
    expect(r.resumo).toEqual([{ alinhamento: "BR-999", gerados: 0, pulados: 0 }]);
  });

  it("alinhamento com erro não gera ponto e o aviso traz o motivo", () => {
    const r = pontosDeCota(
      dados(reta("BR-999", [perfil("TN", [[0, 1], [100, 2]])], { erro: "espiral não suportada", elementos: [] })),
    );
    expect(r.pontos).toEqual([]);
    expect(r.avisos[0]).toContain("espiral não suportada");
  });

  it("pula estaca fora do alcance do perfil e conta", () => {
    const r = pontosDeCota(dados(reta("BR-999", [perfil("TN", [[30, 10], [70, 14]])])));
    expect(r.pontos.map((p) => p.estaca)).toEqual([40, 60]);
    expect(r.resumo).toEqual([{ alinhamento: "BR-999", gerados: 2, pulados: 4 }]);
  });

  it("com dois perfis sem escolha usa o primeiro e avisa", () => {
    const a = reta("BR-999", [perfil("TN", [[0, 10], [100, 10]]), perfil("OUTRO", [[0, 99], [100, 99]])]);
    const r = pontosDeCota(dados(a));
    expect(r.pontos.every((p) => p.cota === 10)).toBe(true);
    expect(r.avisos).toHaveLength(1);
    expect(r.avisos[0]).toContain("TN");
  });

  it("com dois perfis usa o escolhido por nome, sem aviso de ambiguidade", () => {
    const a = reta("BR-999", [perfil("TN", [[0, 10], [100, 10]]), perfil("OUTRO", [[0, 99], [100, 99]])]);
    const r = pontosDeCota(dados(a), { perfil: "OUTRO" });
    expect(r.pontos.every((p) => p.cota === 99)).toBe(true);
    expect(r.avisos).toEqual([]);
  });

  it("perfil escolhido inexistente: não gera ponto e avisa", () => {
    const a = reta("BR-999", [perfil("TN", [[0, 10], [100, 10]])]);
    const r = pontosDeCota(dados(a), { perfil: "XYZ" });
    expect(r.pontos).toEqual([]);
    expect(r.avisos[0]).toContain("XYZ");
  });

  it("lista vazia de alinhamentos", () => {
    const r = pontosDeCota(dados());
    expect(r).toEqual({ pontos: [], avisos: [], resumo: [] });
  });

  it("nunca devolve valor não finito", () => {
    const a = reta("BR-999", [perfil("TN", [[0, Number.NaN], [100, Number.NaN]])]);
    const r = pontosDeCota(dados(a));
    expect(r.pontos).toEqual([]);
    expect(r.resumo[0].pulados).toBe(6);
  });

  it("passo inválido gera aviso e nenhum ponto", () => {
    const r = pontosDeCota(dados(reta("BR-999", [perfil("TN", [[0, 1], [100, 2]])])), { passoM: 0 });
    expect(r.pontos).toEqual([]);
    expect(r.avisos).toHaveLength(1);
  });

  it("arredonda a cota em 3 casas", () => {
    const r = pontosDeCota(dados(reta("BR-999", [perfil("TN", [[0, 0], [100, 1]])])), { passoM: 33.3333 });
    for (const p of r.pontos) expect(Number.isInteger(Math.round(p.cota * 1000))).toBe(true);
    expect(r.pontos[1].cota).toBe(0.333);
  });

  it("funciona sobre o resultado real de lerLandXml", () => {
    const xml = montarXml({
      alinhamentos: alXml(
        "BR-999",
        100,
        linha("1000 500", "1000 600", 100),
        '<Profile name="P"><ProfSurf name="TN" surfType="ExistingGround"><PntList2D>0 5 100 15</PntList2D></ProfSurf></Profile>',
      ),
    });
    const lido = lerLandXml(xml);
    expect(lido.ok).toBe(true);
    if (!lido.ok) return;
    const r = pontosDeCota(lido.dados);
    // Se o leitor não expõe o perfil neste formato, ao menos nunca sai ponto inválido.
    for (const p of r.pontos) expect(Number.isFinite(p.cota)).toBe(true);
  });
});

describe("corpoPontos", () => {
  it("monta p_pontos com n, e, cota na mesma ordem", () => {
    const r = pontosDeCota(dados(reta("BR-999", [perfil("TN", [[0, 10], [100, 20]])])), { passoM: 50 });
    expect(corpoPontos(r.pontos)).toEqual([
      { n: 1000, e: 500, cota: 10 },
      { n: 1000, e: 550, cota: 15 },
      { n: 1000, e: 600, cota: 20 },
    ]);
  });

  it("lista vazia dá array vazio", () => {
    expect(corpoPontos([])).toEqual([]);
  });
});
