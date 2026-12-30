import { describe, it, expect } from "vitest";
import {
  podeTransicionar,
  validarTransicaoComDatas,
  efeitoDatasParaTransicao,
  isTarefaStatus,
  isTarefaPrioridade,
  isTarefaOrigemTipo,
  TAREFA_ORIGEM_LABEL,
  KANBAN_COLUNAS,
  calcularPosicao,
  POSICAO_PASSO,
  POSICAO_GAP_MINIMO,
} from "../tarefa";

describe("lib/domain/tarefa — T-63 máquina de status", () => {
  it("4 colunas do kanban na ordem correta", () => {
    expect(KANBAN_COLUNAS).toEqual([
      "aberta",
      "em_andamento",
      "concluida",
      "cancelada",
    ]);
  });

  describe("podeTransicionar", () => {
    it("fluxo feliz: aberta → em_andamento → concluida", () => {
      expect(podeTransicionar("aberta", "em_andamento")).toBe(true);
      expect(podeTransicionar("em_andamento", "concluida")).toBe(true);
    });

    it("cancelamento a partir de aberta e em_andamento", () => {
      expect(podeTransicionar("aberta", "cancelada")).toBe(true);
      expect(podeTransicionar("em_andamento", "cancelada")).toBe(true);
    });

    it("reabertura: concluida/cancelada → aberta; devolver ao backlog", () => {
      expect(podeTransicionar("concluida", "aberta")).toBe(true);
      expect(podeTransicionar("cancelada", "aberta")).toBe(true);
      expect(podeTransicionar("em_andamento", "aberta")).toBe(true);
    });

    it("proíbe saltos: aberta → concluida (kanban exige mover pela coluna do meio)", () => {
      expect(podeTransicionar("aberta", "concluida")).toBe(false);
    });

    it("proíbe concluir a partir de cancelada e cancelar concluída", () => {
      expect(podeTransicionar("cancelada", "concluida")).toBe(false);
      expect(podeTransicionar("concluida", "cancelada")).toBe(false);
      expect(podeTransicionar("concluida", "em_andamento")).toBe(false);
    });
  });

  describe("validarTransicaoComDatas", () => {
    it("mesmo status é no-op ok", () => {
      expect(
        validarTransicaoComDatas({
          de: "aberta",
          para: "aberta",
          dataConclusaoAtual: null,
        })
      ).toBeNull();
    });

    it("transição inválida devolve mensagem pt-BR", () => {
      const msg = validarTransicaoComDatas({
        de: "aberta",
        para: "concluida",
        dataConclusaoAtual: null,
      });
      expect(msg).toContain("Transição inválida");
      expect(msg).toContain("Aberta");
      expect(msg).toContain("Concluída");
    });

    it("reabrir tarefa concluída sem data (dado antigo) não bloqueia", () => {
      expect(
        validarTransicaoComDatas({
          de: "concluida",
          para: "aberta",
          dataConclusaoAtual: null,
        })
      ).toBeNull();
    });
  });

  describe("efeitoDatasParaTransicao", () => {
    it("concluir carimba hoje", () => {
      expect(efeitoDatasParaTransicao("concluida", "2026-08-16")).toEqual({
        data_conclusao: "2026-08-16",
      });
    });

    it("qualquer outro destino limpa a conclusão", () => {
      for (const para of ["aberta", "em_andamento", "cancelada"] as const) {
        expect(efeitoDatasParaTransicao(para, "2026-08-16")).toEqual({
          data_conclusao: null,
        });
      }
    });
  });

  describe("typeguards", () => {
    it("isTarefaStatus", () => {
      expect(isTarefaStatus("aberta")).toBe(true);
      expect(isTarefaStatus("ABERTA")).toBe(false);
      expect(isTarefaStatus("em-andamento")).toBe(false);
    });

    it("isTarefaPrioridade", () => {
      expect(isTarefaPrioridade("urgente")).toBe(true);
      expect(isTarefaPrioridade("média")).toBe(false); // sem acento no domínio
    });

    it("isTarefaOrigemTipo inclui amarracao e manual", () => {
      expect(isTarefaOrigemTipo("amarracao")).toBe(true);
      expect(isTarefaOrigemTipo("manual")).toBe(true);
      expect(isTarefaOrigemTipo("obra")).toBe(false);
    });

    it("fatia 4 (0200): 'aplicacao' é origem válida (Delegar a aplicação esquecida) e tem rótulo", () => {
      expect(isTarefaOrigemTipo("aplicacao")).toBe(true);
      expect(TAREFA_ORIGEM_LABEL.aplicacao).toBe("Aplicação esquecida");
    });
  });
});

describe("lib/domain/tarefa — T-172 calcularPosicao", () => {
  it("constantes do passo e do gap mínimo", () => {
    expect(POSICAO_PASSO).toBe(65536);
    expect(POSICAO_GAP_MINIMO).toBe(1e-6);
  });

  it("coluna vazia (sem vizinhos) => 65536 sem rebalancear", () => {
    expect(calcularPosicao(null, null)).toEqual({
      posicao: 65536,
      rebalancear: false,
    });
  });

  it("topo da coluna: seguinte - passo (não seguinte/2)", () => {
    expect(calcularPosicao(null, 65536)).toEqual({
      posicao: 0,
      rebalancear: false,
    });
  });

  it("topo da coluna aceita posição negativa", () => {
    expect(calcularPosicao(null, -65536)).toEqual({
      posicao: -131072,
      rebalancear: false,
    });
  });

  it("fim da coluna: anterior + passo", () => {
    expect(calcularPosicao(196608, null)).toEqual({
      posicao: 262144,
      rebalancear: false,
    });
  });

  it("meio: média dos vizinhos sem rebalancear", () => {
    expect(calcularPosicao(65536, 131072)).toEqual({
      posicao: 98304,
      rebalancear: false,
    });
  });

  it("gap abaixo do mínimo pede rebalancear e ainda fica estritamente entre", () => {
    const anterior = 1;
    const seguinte = 1 + 1e-7;

    const r = calcularPosicao(anterior, seguinte);

    expect(r.rebalancear).toBe(true);
    expect(r.posicao).toBeGreaterThan(anterior);
    expect(r.posicao).toBeLessThan(seguinte);
  });

  it("anterior igual ao seguinte => RangeError", () => {
    expect(() => calcularPosicao(65536, 65536)).toThrow(RangeError);
  });

  it("anterior maior que o seguinte => RangeError", () => {
    expect(() => calcularPosicao(131072, 65536)).toThrow(RangeError);
  });

  it("valores não finitos => RangeError", () => {
    expect(() => calcularPosicao(Number.NaN, null)).toThrow(RangeError);
    expect(() => calcularPosicao(null, Number.NaN)).toThrow(RangeError);
    expect(() => calcularPosicao(Number.POSITIVE_INFINITY, null)).toThrow(
      RangeError
    );
    expect(() => calcularPosicao(null, Number.NEGATIVE_INFINITY)).toThrow(
      RangeError
    );
    expect(() => calcularPosicao(0, Number.POSITIVE_INFINITY)).toThrow(
      RangeError
    );
  });

  it("20 bissecções seguidas ficam sempre estritamente entre os vizinhos", () => {
    let anterior = 65536;
    let seguinte = 131072;

    for (let i = 0; i < 20; i++) {
      const { posicao, rebalancear } = calcularPosicao(anterior, seguinte);
      expect(posicao).toBeGreaterThan(anterior);
      expect(posicao).toBeLessThan(seguinte);
      expect(rebalancear).toBe(false);
      // alterna o lado para exercitar os dois vizinhos
      if (i % 2 === 0) seguinte = posicao;
      else anterior = posicao;
    }
  });
});
