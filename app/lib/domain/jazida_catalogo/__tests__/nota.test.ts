import { describe, it, expect } from "vitest";
import {
  ATRIBUTOS_NOTA,
  TETOS_REVISAO,
  PENALIZACOES_ESTRATA,
  FAIXAS_STATUS_ESTRATA,
  converterNotaParaStatusTecnico,
  aplicarTetoHeterogeneidade,
  ACAO_REVISAO_PARA_ACAO,
  ERRO_MEDIO_TETO_CONFERENCIA,
} from "../nota";

/**
 * T-119 — regras de nota, tetos, faixas 6-status e conversores.
 * Espelha SPECS-Pavicycle.studio.md §Jazidas §4.
 */

describe("T-119 — jazida_catalogo/nota — atributos ponderados", () => {
  it("7 atributos com pesos somando exatamente 1,00", () => {
    expect(ATRIBUTOS_NOTA).toHaveLength(7);
    const soma = ATRIBUTOS_NOTA.reduce((acc, a) => acc + a.peso, 0);
    expect(soma).toBeCloseTo(1.0, 10);
  });

  it("suporte (CBR/ISC) tem o maior peso (0,30)", () => {
    const pesos = ATRIBUTOS_NOTA.map((a) => a.peso);
    expect(Math.max(...pesos)).toBe(ATRIBUTOS_NOTA[0]?.peso);
    expect(ATRIBUTOS_NOTA.find((a) => a.key === "suporte")?.peso).toBe(0.3);
  });

  it("keys de atributos são únicos", () => {
    const keys = ATRIBUTOS_NOTA.map((a) => a.key);
    expect(new Set(keys).size).toBe(keys.length);
  });
});

describe("T-119 — jazida_catalogo/nota — tetos e penalizações", () => {
  it("TETOS_REVISAO tem as 12 condições da IN com spot checks", () => {
    expect(Object.keys(TETOS_REVISAO)).toHaveLength(12);
    expect(TETOS_REVISAO.sem_cbr_isc_ou_expansao.notaMax).toBe(2.0);
    expect(TETOS_REVISAO.somente_etapa_1.notaMax).toBe(1.5);
    expect(TETOS_REVISAO.mo_ou_impurezas.notaMax).toBe(1.9);
    expect(TETOS_REVISAO.sem_volume.notaMax).toBe(3.2);
    expect(TETOS_REVISAO.solo_brita_sem_dosagem.notaMax).toBe(2.8);
  });

  it("PENALIZACOES_ESTRATA tem as 10 penalizações com spot checks", () => {
    expect(Object.keys(PENALIZACOES_ESTRATA)).toHaveLength(10);
    expect(PENALIZACOES_ESTRATA.restricao_ambiental_impeditiva.notaMax).toBe(1.0);
    expect(PENALIZACOES_ESTRATA.ensaios_incompativeis.notaMax).toBe(1.0);
    expect(PENALIZACOES_ESTRATA.sem_coordenada_confiavel.notaMax).toBe(3.5);
  });

  it("todo teto/penalização tem notaMax dentro de [0, 5]", () => {
    for (const teto of [...Object.values(TETOS_REVISAO), ...Object.values(PENALIZACOES_ESTRATA)]) {
      expect(teto.notaMax).toBeGreaterThanOrEqual(0);
      expect(teto.notaMax).toBeLessThanOrEqual(5);
    }
  });
});

describe("T-119 — jazida_catalogo/nota — faixas 6-status Estrata", () => {
  it("6 faixas em ordem descendente de nota", () => {
    expect(FAIXAS_STATUS_ESTRATA).toHaveLength(6);
    for (let i = 0; i < FAIXAS_STATUS_ESTRATA.length - 1; i++) {
      expect(FAIXAS_STATUS_ESTRATA[i]!.notaMin).toBeGreaterThanOrEqual(
        FAIXAS_STATUS_ESTRATA[i + 1]!.notaMin,
      );
    }
  });

  it("nota 3.0 cai em potencial_em_estudo (primeira correspondência do overlap)", () => {
    const faixa = FAIXAS_STATUS_ESTRATA.find((f) => 3.0 >= f.notaMin && 3.0 <= f.notaMax);
    expect(faixa?.key).toBe("potencial_em_estudo");
  });

  it("cobre o intervalo inteiro 0,0–5,0 sem buraco", () => {
    // décimos inteiros: `+= 0.1` acumula erro de float e erra o boundary 4,5
    for (let decimo = 0; decimo <= 50; decimo++) {
      const nota = decimo / 10;
      const dentro = FAIXAS_STATUS_ESTRATA.some((f) => nota >= f.notaMin && nota <= f.notaMax);
      expect(dentro, `nota ${nota.toFixed(1)} fora de toda faixa`).toBe(true);
    }
  });
});

describe("T-119 — jazida_catalogo/nota — converterNotaParaStatusTecnico", () => {
  it("regra de ouro: dado essencial faltando força inconclusiva mesmo com nota 4,5", () => {
    expect(converterNotaParaStatusTecnico(4.5, { ausenciaDadoEssencial: true })).toBe(
      "inconclusiva_para_pavimento",
    );
    expect(converterNotaParaStatusTecnico(0.5, { ausenciaDadoEssencial: true })).toBe(
      "inconclusiva_para_pavimento",
    );
  });

  it.each([
    [4.0, "apta_para_pavimento"],
    [5.0, "apta_para_pavimento"],
    [3.99, "apta_com_condicionantes"],
    [2.0, "apta_com_condicionantes"],
  ] as const)("nota %s → %s", (nota, esperado) => {
    expect(converterNotaParaStatusTecnico(nota)).toBe(esperado);
  });

  it("abaixo de 2,0: não apta só com desempenho ruim comprovado, senão inconclusiva", () => {
    expect(converterNotaParaStatusTecnico(1.99, { desempenhoRuimComprovado: true })).toBe(
      "nao_apta_para_pavimento",
    );
    expect(converterNotaParaStatusTecnico(1.99)).toBe("inconclusiva_para_pavimento");
    expect(converterNotaParaStatusTecnico(0)).toBe("inconclusiva_para_pavimento");
  });
});

describe("T-119 — jazida_catalogo/nota — aplicarTetoHeterogeneidade", () => {
  it("caso Estrata J396: nota 4,2 com CBR mínimo em faixa pior → 3,4", () => {
    expect(aplicarTetoHeterogeneidade(4.2, 25, 15)).toBe(3.4);
  });

  it("demove no máximo UMA faixa: nota 4,8 → 4,4", () => {
    expect(aplicarTetoHeterogeneidade(4.8, 25, 15)).toBe(4.4);
  });

  it("nota na última faixa (inviável) retorna inalterada", () => {
    expect(aplicarTetoHeterogeneidade(0.3, 25, 15)).toBe(0.3);
  });

  it("material homogêneo (mínimo na mesma faixa do médio) não é capado", () => {
    expect(aplicarTetoHeterogeneidade(4.6, 25, 22)).toBe(4.6);
  });

  it("mínimo em faixa MELHOR que o médio não dispara o teto", () => {
    expect(aplicarTetoHeterogeneidade(4.2, 15, 30)).toBe(4.2);
  });
});

describe("T-119 — jazida_catalogo/nota — de-para de ações (v108)", () => {
  it("mapeia as 7 ações da revisão IN para as 10 do banco", () => {
    expect(Object.keys(ACAO_REVISAO_PARA_ACAO)).toHaveLength(7);
    expect(ACAO_REVISAO_PARA_ACAO.liberar).toBe("liberar_estudo_pavimento");
    expect(ACAO_REVISAO_PARA_ACAO.complementar_ensaios).toBe("complementar_ensaios");
    expect(ACAO_REVISAO_PARA_ACAO.revisar_documentos).toBe("revisar_documentacao");
    expect(ACAO_REVISAO_PARA_ACAO.dosar_mistura).toBe("estudar_mistura_tratamento");
    expect(ACAO_REVISAO_PARA_ACAO.descartar).toBe("descartar_pavimento");
    expect(ACAO_REVISAO_PARA_ACAO.restringir_camada).toBe("liberar_estudo_pavimento");
    expect(ACAO_REVISAO_PARA_ACAO.reclassificar).toBe("depurar_revisoes");
  });
});

describe("T-119 — jazida_catalogo/nota — referência de calibração", () => {
  it("ERRO_MEDIO_TETO_CONFERENCIA registra os 3 valores da Estrata", () => {
    expect(ERRO_MEDIO_TETO_CONFERENCIA.itens17).toBe(0.8);
    expect(ERRO_MEDIO_TETO_CONFERENCIA.itens28SemTeto).toBe(1.37);
    expect(ERRO_MEDIO_TETO_CONFERENCIA.itens28ComTeto).toBe(0.73);
  });
});
