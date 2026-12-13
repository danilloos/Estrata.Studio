import { describe, it, expect } from "vitest";
import { filtrarJazidasDashboard, contarPorConclusao } from "../dashboard";
import type { JazidaDashboardRow } from "../schema";

/**
 * T-124 — filtro e agregação do dashboard gerencial de jazidas.
 * Funções puras, sem IO/DOM — o mapa e a tabela consomem o resultado.
 */

function row(overrides: Partial<JazidaDashboardRow> = {}): JazidaDashboardRow {
  return {
    id: "j1",
    codigo: "J-1",
    nome_curto: "Jazida 1",
    municipio: "Betim",
    uf: "MG",
    rodovia: "BR-381",
    latitude: -19.9,
    longitude: -44.1,
    etapa_atual: "etapa_2",
    nota: 4.0,
    conclusao_viabilidade: "viavel",
    status_tecnico: "apta_para_pavimento",
    acao_recomendada: "liberar_estudo_pavimento",
    ...overrides,
  };
}

describe("T-124 filtrarJazidasDashboard", () => {
  it("sem filtros retorna tudo", () => {
    const rows = [row({ id: "a" }), row({ id: "b" })];
    expect(filtrarJazidasDashboard(rows, {})).toHaveLength(2);
  });

  it("filtra por etapa", () => {
    const rows = [row({ id: "a", etapa_atual: "etapa_1" }), row({ id: "b", etapa_atual: "etapa_3" })];
    const result = filtrarJazidasDashboard(rows, { etapa: "etapa_1" });
    expect(result.map((r) => r.id)).toEqual(["a"]);
  });

  it("filtra por conclusão, incluindo 'sem_analise' pras null", () => {
    const rows = [
      row({ id: "a", conclusao_viabilidade: "viavel" }),
      row({ id: "b", conclusao_viabilidade: null }),
    ];
    expect(filtrarJazidasDashboard(rows, { conclusao: "sem_analise" }).map((r) => r.id)).toEqual(["b"]);
    expect(filtrarJazidasDashboard(rows, { conclusao: "viavel" }).map((r) => r.id)).toEqual(["a"]);
  });

  it("filtra por município e rodovia com match parcial case-insensitive", () => {
    const rows = [row({ id: "a", municipio: "Betim" }), row({ id: "b", municipio: "Contagem" })];
    expect(filtrarJazidasDashboard(rows, { municipio: "bet" }).map((r) => r.id)).toEqual(["a"]);
  });

  it("combina filtros com AND", () => {
    const rows = [
      row({ id: "a", etapa_atual: "etapa_2", conclusao_viabilidade: "viavel" }),
      row({ id: "b", etapa_atual: "etapa_2", conclusao_viabilidade: "inviavel" }),
    ];
    const result = filtrarJazidasDashboard(rows, { etapa: "etapa_2", conclusao: "viavel" });
    expect(result.map((r) => r.id)).toEqual(["a"]);
  });
});

describe("T-124 contarPorConclusao", () => {
  it("conta cada conclusão + sem_analise pras null", () => {
    const rows = [
      row({ conclusao_viabilidade: "viavel" }),
      row({ conclusao_viabilidade: "viavel" }),
      row({ conclusao_viabilidade: "viavel_com_restricoes" }),
      row({ conclusao_viabilidade: null }),
    ];
    const result = contarPorConclusao(rows);
    expect(result.viavel).toBe(2);
    expect(result.viavel_com_restricoes).toBe(1);
    expect(result.inviavel).toBe(0);
    expect(result.inconclusiva).toBe(0);
    expect(result.sem_analise).toBe(1);
  });

  it("array vazio retorna todos os contadores zerados", () => {
    const result = contarPorConclusao([]);
    expect(Object.values(result).every((v) => v === 0)).toBe(true);
  });
});
