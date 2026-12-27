import { describe, it, expect } from "vitest";
import {
  TRECHO_SENTIDOS,
  TRECHO_SENTIDO_LABEL,
  TRECHO_PISTAS,
  TRECHO_PISTA_LABEL,
  TRECHO_FAIXAS,
  TRECHO_FAIXA_LABEL,
  MOTIVOS_APLICACAO,
  MOTIVO_APLICACAO_LABEL,
  ETAPAS_SERVICO,
  ETAPA_SERVICO_LABEL,
  PRODUCAO_UNIDADES,
  PRODUCAO_UNIDADE_LABEL,
  PERIODO_MEDICAO_STATUSES,
  PERIODO_MEDICAO_STATUS_LABEL,
  PERIODO_TRANSICOES,
  PERIODO_ACAO_LABEL,
  isTrechoSentido,
  isTrechoPista,
  isTrechoFaixa,
  normalizarFaixa,
  rotuloFaixa,
  rotuloPista,
  isMotivoAplicacao,
  isEtapaServico,
  isProducaoUnidade,
  isPeriodoMedicaoStatus,
  periodoMedicaoToBadgeStatus,
  motivoAplicacaoToBadgeStatus,
  podeTransitarPeriodo,
  exigeJustificativaPeriodo,
  JUSTIFICATIVA_MIN,
  type TrechoSentido,
  type TrechoPista,
  type TrechoFaixa,
  type MotivoAplicacao,
  type EtapaServico,
  type ProducaoUnidade,
  type PeriodoMedicaoStatus,
} from "../status";
import type { StatusBadgeStatus } from "@/components/ui/StatusBadge";

describe("trecho/status", () => {
  // ---------------------------------------------------------------------------
  // Sentido
  // ---------------------------------------------------------------------------
  describe("TRECHO_SENTIDOS", () => {
    it("contém exatamente 6 sentidos canônicos", () => {
      expect(TRECHO_SENTIDOS).toHaveLength(6);
    });

    it("inclui cardeais + crescente/decrescente", () => {
      expect(TRECHO_SENTIDOS).toContain("norte");
      expect(TRECHO_SENTIDOS).toContain("sul");
      expect(TRECHO_SENTIDOS).toContain("leste");
      expect(TRECHO_SENTIDOS).toContain("oeste");
      expect(TRECHO_SENTIDOS).toContain("crescente");
      expect(TRECHO_SENTIDOS).toContain("decrescente");
    });
  });

  describe("TRECHO_SENTIDO_LABEL", () => {
    it("tem rótulo pt-BR capitalizado para cada sentido", () => {
      expect(TRECHO_SENTIDO_LABEL.norte).toBe("Norte");
      expect(TRECHO_SENTIDO_LABEL.crescente).toBe("Crescente");
    });

    it("cobre todos os sentidos canônicos", () => {
      for (const s of TRECHO_SENTIDOS) {
        expect(TRECHO_SENTIDO_LABEL[s]).toBeTruthy();
      }
    });
  });

  describe("isTrechoSentido", () => {
    it("aceita os 6 sentidos canônicos", () => {
      for (const s of TRECHO_SENTIDOS) {
        expect(isTrechoSentido(s)).toBe(true);
      }
    });

    it("rejeita valores fora do domínio (case-sensitive)", () => {
      expect(isTrechoSentido("Norte")).toBe(false);
      expect(isTrechoSentido("")).toBe(false);
      expect(isTrechoSentido("nordeste")).toBe(false);
    });

    it("restringe o tipo (typeguard)", () => {
      const input: string = "crescente";
      if (isTrechoSentido(input)) {
        const _typed: TrechoSentido = input;
        expect(_typed).toBe("crescente");
      } else {
        throw new Error("deveria ter refinado o tipo");
      }
    });
  });

  // ---------------------------------------------------------------------------
  // Pista
  // ---------------------------------------------------------------------------
  describe("TRECHO_PISTAS", () => {
    it("contém exatamente 3 pistas canônicas", () => {
      expect(TRECHO_PISTAS).toHaveLength(3);
    });

    it("inclui principal/marginal/alca_acesso", () => {
      expect(TRECHO_PISTAS).toContain("principal");
      expect(TRECHO_PISTAS).toContain("marginal");
      expect(TRECHO_PISTAS).toContain("alca_acesso");
    });
  });

  describe("TRECHO_PISTA_LABEL", () => {
    it("tem rótulos legíveis pt-BR", () => {
      expect(TRECHO_PISTA_LABEL.principal).toBe("Pista principal");
      expect(TRECHO_PISTA_LABEL.marginal).toBe("Via marginal");
      expect(TRECHO_PISTA_LABEL.alca_acesso).toBe("Alça de acesso");
    });
  });

  describe("isTrechoPista", () => {
    it("aceita as 3 pistas canônicas", () => {
      for (const p of TRECHO_PISTAS) {
        expect(isTrechoPista(p)).toBe(true);
      }
    });

    it("restringe o tipo (typeguard)", () => {
      const input: string = "marginal";
      if (isTrechoPista(input)) {
        const _typed: TrechoPista = input;
        expect(_typed).toBe("marginal");
      }
    });
  });

  // ---------------------------------------------------------------------------
  // Faixa
  // ---------------------------------------------------------------------------
  describe("TRECHO_FAIXAS", () => {
    it("contém exatamente 5 faixas canônicas", () => {
      expect(TRECHO_FAIXAS).toHaveLength(5);
    });
  });

  describe("isTrechoFaixa", () => {
    it("restringe o tipo (typeguard)", () => {
      const input: string = "faixa_1";
      if (isTrechoFaixa(input)) {
        const _typed: TrechoFaixa = input;
        expect(_typed).toBe("faixa_1");
      }
    });

    it("recusa os códigos antigos (a conversão é de normalizarFaixa)", () => {
      expect(isTrechoFaixa("faixa_a")).toBe(false);
    });
  });

  describe("rótulos das faixas", () => {
    it("Faixa 1, Faixa 2, Faixa 3, Acostamento e Canteiro central", () => {
      expect(TRECHO_FAIXAS.map((f) => TRECHO_FAIXA_LABEL[f])).toEqual([
        "Faixa 1",
        "Faixa 2",
        "Faixa 3",
        "Acostamento",
        "Canteiro central",
      ]);
    });
  });

  describe("normalizarFaixa", () => {
    it("antigo → novo", () => {
      expect(normalizarFaixa("faixa_a")).toBe("faixa_1");
      expect(normalizarFaixa("faixa_b")).toBe("faixa_2");
      expect(normalizarFaixa("faixa_c")).toBe("faixa_3");
    });

    it("novo → novo, e acostamento/central sem mudança", () => {
      for (const v of TRECHO_FAIXAS) expect(normalizarFaixa(v)).toBe(v);
    });

    it("aceita espaço em volta do valor antigo", () => {
      expect(normalizarFaixa(" faixa_b ")).toBe("faixa_2");
    });

    it("desconhecido segue como veio (o schema recusa) e não-texto também", () => {
      expect(normalizarFaixa("faixa_z")).toBe("faixa_z");
      expect(isTrechoFaixa(String(normalizarFaixa("faixa_z")))).toBe(false);
      expect(normalizarFaixa(undefined)).toBeUndefined();
      expect(normalizarFaixa(null)).toBeNull();
    });
  });

  describe("rotuloFaixa", () => {
    it("usa o rótulo novo também para o valor antigo (fila offline e ticket guardado)", () => {
      expect(rotuloFaixa("faixa_a")).toBe("Faixa 1");
      expect(rotuloFaixa("faixa_2")).toBe("Faixa 2");
    });

    it("valor desconhecido aparece como veio; vazio vira traço", () => {
      expect(rotuloFaixa("outra")).toBe("outra");
      expect(rotuloFaixa(null)).toBe("—");
      expect(rotuloFaixa("")).toBe("—");
    });
  });

  // ---------------------------------------------------------------------------
  // Motivo Aplicação (T-28)
  // ---------------------------------------------------------------------------
  describe("MOTIVOS_APLICACAO", () => {
    it("contém exatamente 3 motivos canônicos", () => {
      expect(MOTIVOS_APLICACAO).toHaveLength(3);
    });

    it("inclui os 3 valores spec T-28 verbal", () => {
      expect(MOTIVOS_APLICACAO).toContain("manutencao_corretiva");
      expect(MOTIVOS_APLICACAO).toContain("conservacao_especial_programada");
      expect(MOTIVOS_APLICACAO).toContain("ampliacao_capacidade");
    });
  });

  describe("isMotivoAplicacao", () => {
    it("aceita os 3 motivos canônicos", () => {
      for (const m of MOTIVOS_APLICACAO) {
        expect(isMotivoAplicacao(m)).toBe(true);
      }
    });

    it("rejeita valores não canônicos", () => {
      expect(isMotivoAplicacao("")).toBe(false);
      expect(isMotivoAplicacao("preventiva")).toBe(false);
    });

    it("restringe o tipo (typeguard)", () => {
      const input: string = "manutencao_corretiva";
      if (isMotivoAplicacao(input)) {
        const _typed: MotivoAplicacao = input;
        expect(_typed).toBe("manutencao_corretiva");
      }
    });
  });

  describe("motivoAplicacaoToBadgeStatus", () => {
    it("mapeia cada motivo a um StatusBadgeStatus válido", () => {
      for (const m of MOTIVOS_APLICACAO) {
        const badge = motivoAplicacaoToBadgeStatus(m);
        const validos: StatusBadgeStatus[] = [
          "valido",
          "liberado",
          "conforme",
          "sincronizado",
          "concluida",
          "aprovado",
          "atencao",
          "pendente",
          "em-execucao",
          "bloqueado",
          "nao-conforme",
          "reprovado",
          "rascunho",
          "planejada",
        ];
        expect(validos).toContain(badge);
      }
    });

    it("mapeia corretiva→reprovado, preventiva→em-execucao, ampliação→liberado", () => {
      expect(motivoAplicacaoToBadgeStatus("manutencao_corretiva")).toBe(
        "reprovado"
      );
      expect(
        motivoAplicacaoToBadgeStatus("conservacao_especial_programada")
      ).toBe("em-execucao");
      expect(motivoAplicacaoToBadgeStatus("ampliacao_capacidade")).toBe(
        "liberado"
      );
    });
  });

  // ---------------------------------------------------------------------------
  // Etapa de Serviço (T-29)
  // ---------------------------------------------------------------------------
  describe("ETAPAS_SERVICO", () => {
    it("contém exatamente 8 etapas canônicas", () => {
      expect(ETAPAS_SERVICO).toHaveLength(8);
    });

    it("inclui os 8 valores spec T-29 verbal", () => {
      const esperadas = [
        "base_pavimentacao",
        "sub_base_pavimentacao",
        "regularizacao_subleito",
        "capa_asfaltica",
        "concreto_asfaltico",
        "corpo_aterro",
        "pavimento_fresado",
        "outro",
      ];
      for (const e of esperadas) {
        expect(ETAPAS_SERVICO).toContain(e);
      }
    });
  });

  describe("ETAPA_SERVICO_LABEL", () => {
    it("diferencia capa_asfaltica vs concreto_asfaltico", () => {
      // Crítico: capa=papel da camada, concreto_asfaltico=material (CBUQ).
      expect(ETAPA_SERVICO_LABEL.capa_asfaltica).toBe("Capa asfáltica");
      expect(ETAPA_SERVICO_LABEL.concreto_asfaltico).toBe(
        "Concreto asfáltico"
      );
      expect(ETAPA_SERVICO_LABEL.capa_asfaltica).not.toBe(
        ETAPA_SERVICO_LABEL.concreto_asfaltico
      );
    });
  });

  describe("isEtapaServico", () => {
    it("aceita as 8 etapas canônicas", () => {
      for (const e of ETAPAS_SERVICO) {
        expect(isEtapaServico(e)).toBe(true);
      }
    });

    it("rejeita valores não canônicos", () => {
      expect(isEtapaServico("")).toBe(false);
      expect(isEtapaServico("recapeamento")).toBe(false);
    });

    it("restringe o tipo (typeguard)", () => {
      const input: string = "corpo_aterro";
      if (isEtapaServico(input)) {
        const _typed: EtapaServico = input;
        expect(_typed).toBe("corpo_aterro");
      }
    });
  });

  // ---------------------------------------------------------------------------
  // Unidade de Produção (T-29)
  // ---------------------------------------------------------------------------
  describe("PRODUCAO_UNIDADES", () => {
    it("contém exatamente 4 unidades", () => {
      expect(PRODUCAO_UNIDADES).toHaveLength(4);
    });

    it("inclui m3/m2/t/ml", () => {
      for (const u of ["m3", "m2", "t", "ml"] as ProducaoUnidade[]) {
        expect(PRODUCAO_UNIDADES).toContain(u);
      }
    });
  });

  describe("PRODUCAO_UNIDADE_LABEL", () => {
    it("renderiza m³/m² com sobre-3/2 (unicode)", () => {
      expect(PRODUCAO_UNIDADE_LABEL.m3).toBe("m³");
      expect(PRODUCAO_UNIDADE_LABEL.m2).toBe("m²");
      expect(PRODUCAO_UNIDADE_LABEL.t).toBe("t");
      expect(PRODUCAO_UNIDADE_LABEL.ml).toBe("ml");
    });
  });

  describe("isProducaoUnidade", () => {
    it("restringe o tipo (typeguard)", () => {
      const input: string = "m3";
      if (isProducaoUnidade(input)) {
        const _typed: ProducaoUnidade = input;
        expect(_typed).toBe("m3");
      }
    });

    it("rejeita variações não canônicas", () => {
      expect(isProducaoUnidade("M3")).toBe(false);
      expect(isProducaoUnidade("kg")).toBe(false);
    });
  });

  // ---------------------------------------------------------------------------
  // Período Medição Status (T-29 importado p/ UI)
  // ---------------------------------------------------------------------------
  describe("PERIODO_MEDICAO_STATUSES", () => {
    it("contém exatamente 4 status", () => {
      expect(PERIODO_MEDICAO_STATUSES).toHaveLength(4);
    });

    it("inclui aberto/em_fechamento/fechado/cancelado", () => {
      expect(PERIODO_MEDICAO_STATUSES).toContain("aberto");
      expect(PERIODO_MEDICAO_STATUSES).toContain("em_fechamento");
      expect(PERIODO_MEDICAO_STATUSES).toContain("fechado");
      expect(PERIODO_MEDICAO_STATUSES).toContain("cancelado");
    });
  });

  describe("isPeriodoMedicaoStatus", () => {
    it("restringe o tipo (typeguard)", () => {
      const input: string = "aberto";
      if (isPeriodoMedicaoStatus(input)) {
        const _typed: PeriodoMedicaoStatus = input;
        expect(_typed).toBe("aberto");
      }
    });
  });

  describe("periodoMedicaoToBadgeStatus", () => {
    it("mapeia cada status a um StatusBadgeStatus válido", () => {
      for (const s of PERIODO_MEDICAO_STATUSES) {
        const badge = periodoMedicaoToBadgeStatus(s);
        const validos: StatusBadgeStatus[] = [
          "valido",
          "liberado",
          "conforme",
          "sincronizado",
          "concluida",
          "aprovado",
          "atencao",
          "pendente",
          "em-execucao",
          "bloqueado",
          "nao-conforme",
          "reprovado",
          "rascunho",
          "planejada",
        ];
        expect(validos).toContain(badge);
      }
    });

    it("NUNCA retorna 'cancelado' (StatusBadge não tem esse valor)", () => {
      // Defesa contra regressão: cancelado não existe em StatusBadgeStatus.
      // Usa 'bloqueado' como fallback (mapping original T-24).
      for (const s of PERIODO_MEDICAO_STATUSES) {
        expect(periodoMedicaoToBadgeStatus(s)).not.toBe("cancelado" as never);
      }
    });

    it("mapeia aberto→aprovado (verde), fechado→liberado", () => {
      expect(periodoMedicaoToBadgeStatus("aberto")).toBe("aprovado");
      expect(periodoMedicaoToBadgeStatus("em_fechamento")).toBe("em-execucao");
      expect(periodoMedicaoToBadgeStatus("fechado")).toBe("liberado");
      expect(periodoMedicaoToBadgeStatus("cancelado")).toBe("bloqueado");
    });
  });

  // ---------------------------------------------------------------------------
  // T-29.B — Máquina de transições do período
  // ---------------------------------------------------------------------------
  describe("PERIODO_TRANSICOES", () => {
    it("aberto permite 3 saídas: em_fechamento, fechado, cancelado", () => {
      expect(PERIODO_TRANSICOES.aberto).toEqual([
        "em_fechamento",
        "fechado",
        "cancelado",
      ]);
    });

    it("em_fechamento permite 3 saídas: aberto (reabrir), fechado, cancelado", () => {
      expect(PERIODO_TRANSICOES.em_fechamento).toEqual([
        "aberto",
        "fechado",
        "cancelado",
      ]);
    });

    it("fechado permite reabrir (T-272 F7, só admin/gestor com justificativa) e cancelar (trigger DB trg_pm_immutable)", () => {
      expect(PERIODO_TRANSICOES.fechado).toEqual(["aberto", "cancelado"]);
    });

    it("cancelado é terminal — sem transições permitidas", () => {
      expect(PERIODO_TRANSICOES.cancelado).toEqual([]);
    });

    it("define entradas para todos os 4 status canônicos", () => {
      for (const s of PERIODO_MEDICAO_STATUSES) {
        expect(PERIODO_TRANSICOES[s]).toBeDefined();
        expect(Array.isArray(PERIODO_TRANSICOES[s])).toBe(true);
      }
    });
  });

  describe("PERIODO_ACAO_LABEL", () => {
    it("tem rótulo pt-BR para cada destino de transição", () => {
      expect(PERIODO_ACAO_LABEL.aberto).toBe("Reabrir período");
      expect(PERIODO_ACAO_LABEL.em_fechamento).toBe("Iniciar fechamento");
      expect(PERIODO_ACAO_LABEL.fechado).toBe("Fechar período");
      expect(PERIODO_ACAO_LABEL.cancelado).toBe("Cancelar período");
    });

    it("cobre todos os status canônicos", () => {
      for (const s of PERIODO_MEDICAO_STATUSES) {
        expect(PERIODO_ACAO_LABEL[s]).toBeTruthy();
      }
    });
  });

  describe("podeTransitarPeriodo", () => {
    it("permite aberto→em_fechamento, aberto→fechado, aberto→cancelado", () => {
      expect(podeTransitarPeriodo("aberto", "em_fechamento")).toBe(true);
      expect(podeTransitarPeriodo("aberto", "fechado")).toBe(true);
      expect(podeTransitarPeriodo("aberto", "cancelado")).toBe(true);
    });

    it("permite em_fechamento→aberto (reabrir), →fechado, →cancelado", () => {
      expect(podeTransitarPeriodo("em_fechamento", "aberto")).toBe(true);
      expect(podeTransitarPeriodo("em_fechamento", "fechado")).toBe(true);
      expect(podeTransitarPeriodo("em_fechamento", "cancelado")).toBe(true);
    });

    it("permite fechado→cancelado (única saída por trigger DB)", () => {
      expect(podeTransitarPeriodo("fechado", "cancelado")).toBe(true);
    });

    it("permite fechado→aberto (T-272 F7); proíbe as outras saídas de fechado", () => {
      expect(podeTransitarPeriodo("fechado", "aberto")).toBe(true);
      expect(podeTransitarPeriodo("fechado", "em_fechamento")).toBe(false);
      expect(podeTransitarPeriodo("fechado", "fechado")).toBe(false);
    });

    it("proíbe qualquer transição saindo de cancelado (terminal)", () => {
      expect(podeTransitarPeriodo("cancelado", "aberto")).toBe(false);
      expect(podeTransitarPeriodo("cancelado", "em_fechamento")).toBe(false);
      expect(podeTransitarPeriodo("cancelado", "fechado")).toBe(false);
      expect(podeTransitarPeriodo("cancelado", "cancelado")).toBe(false);
    });

    it("proíbe aberto→aberto (não há auto-transição)", () => {
      expect(podeTransitarPeriodo("aberto", "aberto")).toBe(false);
    });
  });

  describe("exigeJustificativaPeriodo", () => {
    it("exige justificativa para cancelar de qualquer origem", () => {
      expect(exigeJustificativaPeriodo("aberto", "cancelado")).toBe(true);
      expect(exigeJustificativaPeriodo("em_fechamento", "cancelado")).toBe(true);
      expect(exigeJustificativaPeriodo("fechado", "cancelado")).toBe(true);
    });

    it("exige justificativa para reabrir (em_fechamento→aberto)", () => {
      expect(exigeJustificativaPeriodo("em_fechamento", "aberto")).toBe(true);
    });

    it("exige justificativa para reabrir período fechado (fechado→aberto, T-272 F7)", () => {
      expect(exigeJustificativaPeriodo("fechado", "aberto")).toBe(true);
    });

    it("JUSTIFICATIVA_MIN é 10 (o mesmo mínimo de lote, dosagem e período; espelhado na trigger 0163)", () => {
      expect(JUSTIFICATIVA_MIN).toBe(10);
    });

    it("exige justificativa para fechar período, de qualquer origem (2026-08-29: DS §6.3)", () => {
      expect(exigeJustificativaPeriodo("aberto", "fechado")).toBe(true);
      expect(exigeJustificativaPeriodo("em_fechamento", "fechado")).toBe(true);
    });

    it("não exige para iniciar fechamento (aberto→em_fechamento)", () => {
      expect(exigeJustificativaPeriodo("aberto", "em_fechamento")).toBe(false);
    });

    // P4 — gate fechar_periodo (destino "fechado" só).
    describe("gate fechar_periodo (P4)", () => {
      it("destino=fechado com gate.exigeJustificativa=false: gate vence o hardcoded", () => {
        expect(
          exigeJustificativaPeriodo("aberto", "fechado", { exigeJustificativa: false })
        ).toBe(false);
      });

      it("destino=fechado sem gate: cai no hardcoded (true)", () => {
        expect(exigeJustificativaPeriodo("aberto", "fechado")).toBe(true);
      });

      it("cancelar/reabrir ignoram gate (não são a ação 'fechar')", () => {
        expect(
          exigeJustificativaPeriodo("aberto", "cancelado", { exigeJustificativa: false })
        ).toBe(true);
        expect(
          exigeJustificativaPeriodo("em_fechamento", "aberto", { exigeJustificativa: false })
        ).toBe(true);
      });
    });
  });
});

describe("rotuloPista", () => {
  it("troca o código pelo nome; texto livre passa como veio; vazio vira traço", () => {
    expect(rotuloPista("principal")).toBe("Pista principal");
    expect(rotuloPista("alca_acesso")).toBe("Alça de acesso");
    expect(rotuloPista("Marginal sul")).toBe("Marginal sul");
    expect(rotuloPista(null)).toBe("—");
  });
});
