import { describe, it, expect } from "vitest";
import { computeChecklistEtapa, SITUACAO_LABEL } from "../checklist";
import type { EvidenciaStatusRow } from "../schema";

/**
 * T-122a — checklist automático por etapa.
 *
 * Cruza os requisitos documentais verbatim da IN §5 (catálogo T-119,
 * `CHECKLIST_ETAPA_1..4`) com o status das evidências cadastradas
 * (`jazida_evidencia`, mig 0063). Função pura — sem IO.
 */

function ev(item_key: string, status: string): EvidenciaStatusRow {
  return { item_key, status };
}

describe("T-122a computeChecklistEtapa", () => {
  it("marca requisito sem itemKeys como sem_vinculo (processo, não verificável)", () => {
    // Arrange — Etapa 1 tem requisitos de processo ("Planilha Mestra iniciada")
    const evidencias: EvidenciaStatusRow[] = [];

    // Act
    const resultado = computeChecklistEtapa("etapa_1", evidencias);

    // Assert
    const semVinculo = resultado.linhas.filter((l) => l.situacao === "sem_vinculo");
    expect(semVinculo.length).toBeGreaterThan(0);
    expect(semVinculo.every((l) => l.itemKeys.length === 0)).toBe(true);
  });

  it("marca requisito como atendido quando todos os itens vinculados estão ok", () => {
    // Arrange — "Coordenadas GPS" vincula item_key "coordenadas"
    const evidencias = [ev("coordenadas", "ok")];

    // Act
    const resultado = computeChecklistEtapa("etapa_1", evidencias);

    // Assert
    const linha = resultado.linhas.find((l) => l.itemKeys.includes("coordenadas"));
    expect(linha?.situacao).toBe("atendido");
  });

  it("trata item sem linha cadastrada como nao_avaliado, nunca como ausente", () => {
    // Arrange — nenhuma evidência cadastrada: silêncio documental ≠ ausência
    const resultado = computeChecklistEtapa("etapa_1", []);

    // Act
    const linha = resultado.linhas.find((l) => l.itemKeys.includes("coordenadas"));

    // Assert
    expect(linha?.situacao).toBe("nao_avaliado");
    expect(linha?.situacao).not.toBe("ausente");
  });

  it("agrega pelo pior status quando o requisito vincula vários itens", () => {
    // Arrange — "Proctor Intermediário e Modificado" vincula os dois itens;
    // conflitante vence ok na agregação
    const resultado = computeChecklistEtapa("etapa_2", [
      ev("proctor_intermediario", "ok"),
      ev("proctor_modificado", "conflitante"),
    ]);

    // Act
    const linha = resultado.linhas.find(
      (l) =>
        l.itemKeys.includes("proctor_intermediario") &&
        l.itemKeys.includes("proctor_modificado")
    );

    // Assert
    expect(linha?.situacao).toBe("conflitante");
  });

  it("ignora itens nao_aplicavel na agregação em vez de penalizar", () => {
    // Arrange
    const resultado = computeChecklistEtapa("etapa_1", [
      ev("coordenadas", "nao_aplicavel"),
    ]);

    // Act
    const linha = resultado.linhas.find((l) => l.itemKeys.includes("coordenadas"));

    // Assert — todos os itens não aplicáveis → requisito não aplicável
    expect(linha?.situacao).toBe("nao_aplicavel");
  });

  it("conta atendidos sobre os requisitos verificáveis e aplicáveis", () => {
    // Arrange — 1 item ok, resto em silêncio
    const resultado = computeChecklistEtapa("etapa_1", [ev("coordenadas", "ok")]);

    // Assert
    expect(resultado.resumo.atendidos).toBe(1);
    expect(resultado.resumo.verificaveis).toBeGreaterThan(1);
    expect(resultado.resumo.verificaveis).toBeLessThan(resultado.linhas.length);
  });

  it("não conta requisito condicional como pendência", () => {
    // Arrange — os 3 condicionais do catálogo vivem nas etapas 3 e 4
    // ("poço sim, poço não" · Anexo 2C · destinação/descarte)
    const resultado = computeChecklistEtapa("etapa_4", []);

    // Assert — condicionais existem e ficam fora de pendencias
    const condicionais = resultado.linhas.filter((l) => l.condicional);
    expect(condicionais.length).toBeGreaterThan(0);
    expect(resultado.resumo.pendencias).toBe(
      resultado.linhas.filter(
        (l) =>
          !l.condicional &&
          l.itemKeys.length > 0 &&
          (l.situacao === "ausente" ||
            l.situacao === "nao_avaliado" ||
            l.situacao === "conflitante" ||
            l.situacao === "parcial")
      ).length
    );
  });

  it("cobre as 4 etapas com contagens verbatim da IN §5 (11/17/14/6)", () => {
    // Arrange / Act
    const contagens = (["etapa_1", "etapa_2", "etapa_3", "etapa_4"] as const).map(
      (e) => computeChecklistEtapa(e, []).linhas.length
    );

    // Assert
    expect(contagens).toEqual([11, 17, 14, 6]);
  });

  it("expõe rótulo pt-BR para toda situação possível", () => {
    // Arrange
    const resultado = computeChecklistEtapa("etapa_3", [ev("topografia", "parcial")]);

    // Assert
    for (const linha of resultado.linhas) {
      expect(SITUACAO_LABEL[linha.situacao]).toBeTruthy();
    }
  });
});
