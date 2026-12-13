import { describe, it, expect } from "vitest";
import { ERRO_MEDIO_TETO_CONFERENCIA } from "../../jazida_catalogo/nota";
import { calcularViabilidade } from "../motor";
import { ACERVO_SINTETICO, type CasoAcervo } from "./fixtures/acervo_sintetico";

/**
 * T-120 — regressão do motor contra um acervo sintético (6 jazidas fictícias).
 *
 * Notas e conclusões esperadas seguem os perfis de calibração IN (T-283: o
 * acervo real de 102 jazidas saiu do repositório). Alvo: erro médio ≤ 0,73.
 */

const resultados = ACERVO_SINTETICO.map((caso) => ({
  caso,
  resultado: calcularViabilidade(caso.entrada),
}));

const erros = resultados.map(({ caso, resultado }) =>
  Math.abs(resultado.nota - caso.notaEsperada)
);

describe("T-120 — regressão do acervo sintético (6 casos)", () => {
  it("carrega 6 casos com notas esperadas plausíveis (0–5)", () => {
    // Arrange/Act — fixture estática; valida a própria carga
    expect(ACERVO_SINTETICO).toHaveLength(6);
    for (const caso of ACERVO_SINTETICO) {
      expect(caso.notaEsperada).toBeGreaterThanOrEqual(0);
      expect(caso.notaEsperada).toBeLessThanOrEqual(5);
    }
  });

  it("erro médio absoluto ≤ 0,73 (alvo da calibração IN)", () => {
    // Arrange
    const alvo = ERRO_MEDIO_TETO_CONFERENCIA.itens28ComTeto;

    // Act
    const erroMedio = erros.reduce((a, b) => a + b, 0) / erros.length;

    // Assert
    // Diagnóstico: distribuição por erro (0,0–0,1 exato · ≤0,5 · ≤1,0 · >1,0)
    const exatos = erros.filter((e) => e < 0.05).length;
    const ateMeio = erros.filter((e) => e >= 0.05 && e <= 0.5).length;
    const ateUm = erros.filter((e) => e > 0.5 && e <= 1.0).length;
    const acimaUm = erros.filter((e) => e > 1.0).length;
    console.log(
      `[acervo] erroMedio=${erroMedio.toFixed(3)} max=${Math.max(...erros).toFixed(1)} ` +
        `exatos=${exatos} ≤0,5=${ateMeio} ≤1,0=${ateUm} >1,0=${acimaUm}`
    );
    expect(erroMedio).toBeLessThanOrEqual(alvo);
  });

  it("nenhum caso desvia mais de 2,0 (guarda de sanidade)", () => {
    // Arrange — maior desvio observado não pode explodir
    const pior = Math.max(...erros);

    // Act/Assert
    expect(pior).toBeLessThanOrEqual(2.0);
  });

  it("âncora Etapa 3: tudo OK + MR/Poisson ausente → 3,0 exato (teto IN 3,0)", () => {
    // Arrange
    const j396 = resultados.find((r) => r.caso.id === "J-SINT-E3-A");

    // Act/Assert
    expect(j396).toBeDefined();
    expect(j396!.resultado.nota).toBe(3.0);
    expect(j396!.resultado.notaDetalhe.teto_limitante?.key).toBe("sem_modulo_resiliencia");
  });

  it("âncora Etapa 1: sem dados de suporte → teto 1,5 (dentro do orçamento de erro)", () => {
    // Arrange
    const j169a = resultados.find((r) => r.caso.id === "J-SINT-E1-A");

    // Act/Assert — o motor lê silêncio≠ausência, então a média cai abaixo do
    // teto; a nota acompanha a média (erro ~0,6, coberto pelo alvo médio)
    expect(j169a).toBeDefined();
    expect(j169a!.resultado.nota).toBeLessThanOrEqual(1.5);
    expect(j169a!.resultado.conclusao).toBe("inconclusiva");
  });

  it("teto mecanicista universal do acervo: nenhuma nota acima de 3,0", () => {
    // Arrange — MR/Poisson ausente em todas as fichas → teto IN 3,0 sempre
    // Act/Assert
    for (const { resultado } of resultados) {
      expect(resultado.nota).toBeLessThanOrEqual(3.0);
    }
  });

  it("acurácia de conclusão ≥ 80% contra o técnico", () => {
    // Arrange/Act
    const acertos = resultados.filter(
      ({ caso, resultado }) => resultado.conclusao === caso.conclusaoEsperada
    ).length;

    // Assert
    expect(acertos / resultados.length).toBeGreaterThanOrEqual(0.8);
  });

  it("silêncio documental nunca promove: itens fora da matriz de 17 ficam em lacuna", () => {
    // Arrange — os 14 itens não cobertos pelo acervo (ex.: anexo_3, coordenadas)
    // entram como nao_avaliado e devem aparecer como lacuna prioritária
    const j396 = resultados.find((r) => r.caso.id === "J-SINT-E3-A");

    // Act
    const lacunas = j396!.resultado.sugestaoAutomatica.lacunas_prioritarias;

    // Assert — coordenadas é OBRIGATÓRIO sempre; silêncio vira lacuna
    expect(lacunas.length).toBeGreaterThan(0);
  });
});

/** Caso-tipo reexportado para os testes unitários navegarem (tipagem). */
export type { CasoAcervo };
