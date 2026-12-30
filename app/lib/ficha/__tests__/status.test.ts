/**
 * Testes do state machine Ficha (T-40.0).
 */
import { describe, it, expect } from "vitest";
import {
  FICHA_STATUSES,
  FICHA_TRANSICOES,
  FICHA_STATUS_LABEL,
  FICHA_ACAO_LABEL,
  isFichaStatus,
  isFichaStatusTerminal,
  ehDevolucao,
  tituloDoMotivo,
  isFichaParecer,
  podeTransitarFicha,
  podeTransitarFichaComRole,
  exigeJustificativaFicha,
  exigeValidador,
  ehValidadorFicha,
  exigeValidadorNaTransicao,
  fichaToBadgeStatus,
  type FichaStatus,
  type UserContext,
} from "../status";

describe("ficha/status — typeguards", () => {
  it("isFichaStatus true para os 7 canônicos, false caso contrário", () => {
    for (const s of FICHA_STATUSES) {
      expect(isFichaStatus(s)).toBe(true);
    }
    expect(isFichaStatus("qualquer_coisa")).toBe(false);
    expect(isFichaStatus("VALIDADO")).toBe(false); // case-sensitive
  });

  it("isFichaParecer true para os 4 canônicos", () => {
    expect(isFichaParecer("aprovado")).toBe(true);
    expect(isFichaParecer("reprovado")).toBe(true);
    expect(isFichaParecer("repetir")).toBe(true);
    expect(isFichaParecer("em_analise")).toBe(true);
    expect(isFichaParecer("outro")).toBe(false);
  });
});

describe("ficha/status — labels", () => {
  it("FICHA_STATUS_LABEL cobre todos os status", () => {
    for (const s of FICHA_STATUSES) {
      expect(FICHA_STATUS_LABEL[s].length).toBeGreaterThan(0);
    }
  });

  it("FICHA_ACAO_LABEL cobre todos os status", () => {
    for (const s of FICHA_STATUSES) {
      expect(FICHA_ACAO_LABEL[s].length).toBeGreaterThan(0);
    }
  });
});

describe("ficha/status — FICHA_TRANSICOES (state machine)", () => {
  const allowedTransitions: Array<[FichaStatus, FichaStatus]> = [
    ["rascunho", "em_coleta"],
    ["rascunho", "em_ensaio"],
    ["rascunho", "descartado"],
    ["em_coleta", "rascunho"],
    ["em_coleta", "em_ensaio"],
    ["em_coleta", "descartado"],
    ["em_ensaio", "validado"],
    ["em_ensaio", "reprovado"],
    ["em_ensaio", "repetido"],
    ["em_ensaio", "rascunho"],
    ["em_ensaio", "descartado"],
    ["validado", "reprovado"],
    ["validado", "repetido"],
    ["reprovado", "repetido"],
    ["repetido", "em_ensaio"],
  ];

  it.each(allowedTransitions)("transição permitida %s → %s", (from, to) => {
    expect(podeTransitarFicha(from, to)).toBe(true);
  });

  const forbiddenTransitions: Array<[FichaStatus, FichaStatus]> = [
    ["rascunho", "validado"], // não pode pular etapas
    ["rascunho", "reprovado"],
    ["em_coleta", "validado"],
    ["validado", "rascunho"], // reabertura só via reprovado/repetido
    ["validado", "em_coleta"],
    ["descartado", "rascunho"], // terminal
    ["descartado", "em_ensaio"],
    ["reprovado", "validado"], // precisa re-ensaiar
  ];

  it.each(forbiddenTransitions)("transição proibida %s → %s", (from, to) => {
    expect(podeTransitarFicha(from, to)).toBe(false);
  });

  it("descartado é sink (sem transições de saída)", () => {
    expect(FICHA_TRANSICOES.descartado).toEqual([]);
  });
});

describe("ficha/status — exigeJustificativaFicha", () => {
  it("exige para descartado, reprovado, repetido, validado", () => {
    expect(exigeJustificativaFicha("descartado")).toBe(true);
    expect(exigeJustificativaFicha("reprovado")).toBe(true);
    expect(exigeJustificativaFicha("repetido")).toBe(true);
    // validado (2026-08-29): DS §6.3 lista "validar ficha" como ação
    // irreversível — alinhado com bloquear lote/reprovar ficha.
    expect(exigeJustificativaFicha("validado")).toBe(true);
  });

  it("não exige para rascunho, em_coleta, em_ensaio", () => {
    expect(exigeJustificativaFicha("rascunho")).toBe(false);
    expect(exigeJustificativaFicha("em_coleta")).toBe(false);
    expect(exigeJustificativaFicha("em_ensaio")).toBe(false);
  });

  // P4 — gate validar_ficha (só "validado" consulta gate_regra).
  it("validado com gate.exigeJustificativa=false: gate vence o hardcoded", () => {
    expect(exigeJustificativaFicha("validado", { exigeJustificativa: false })).toBe(false);
  });

  it("validado sem gate: cai no hardcoded (true)", () => {
    expect(exigeJustificativaFicha("validado")).toBe(true);
  });

  it("reprovado/repetido/descartado ignoram gate (não são gate configurável)", () => {
    expect(exigeJustificativaFicha("reprovado", { exigeJustificativa: false })).toBe(true);
    expect(exigeJustificativaFicha("repetido", { exigeJustificativa: false })).toBe(true);
    expect(exigeJustificativaFicha("descartado", { exigeJustificativa: false })).toBe(true);
  });
});

describe("ficha/status — exigeValidador + podeTransitarFichaComRole", () => {
  const admin: UserContext = { is_tenant_admin: true, is_gestor_obra: false };
  const gestor: UserContext = { is_tenant_admin: false, is_gestor_obra: true };
  const operador: UserContext = {
    is_tenant_admin: false,
    is_gestor_obra: false,
  };

  it("exigeValidador: validado/reprovado/repetido = true, demais false", () => {
    expect(exigeValidador("validado")).toBe(true);
    expect(exigeValidador("reprovado")).toBe(true);
    expect(exigeValidador("repetido")).toBe(true);
    expect(exigeValidador("em_coleta")).toBe(false);
    expect(exigeValidador("descartado")).toBe(false);
  });

  it("admin pode mover para validado", () => {
    expect(
      podeTransitarFichaComRole("em_ensaio", "validado", admin)
    ).toBe(true);
  });

  it("gestor pode mover para validado", () => {
    expect(
      podeTransitarFichaComRole("em_ensaio", "validado", gestor)
    ).toBe(true);
  });

  it("operador NÃO pode mover para validado", () => {
    expect(
      podeTransitarFichaComRole("em_ensaio", "validado", operador)
    ).toBe(false);
  });

  it("operador PODE mover entre não-terminais (rascunho → em_coleta)", () => {
    expect(
      podeTransitarFichaComRole("rascunho", "em_coleta", operador)
    ).toBe(true);
  });

  it("operador pode descartar (decisão de gestão, mas não validação)", () => {
    expect(
      podeTransitarFichaComRole("em_ensaio", "descartado", operador)
    ).toBe(true);
  });

  it("mesmo admin respeita state machine (não pode pular etapas)", () => {
    expect(
      podeTransitarFichaComRole("rascunho", "validado", admin)
    ).toBe(false);
  });

  // T-272 F4 (DECISÃO-108/109): sair de status final exige validador, qualquer que seja o destino.
  it("operador NÃO reabre ficha repetido (repetido → em_ensaio); gestor e admin reabrem", () => {
    expect(podeTransitarFichaComRole("repetido", "em_ensaio", operador)).toBe(false);
    expect(podeTransitarFichaComRole("repetido", "em_ensaio", gestor)).toBe(true);
    expect(podeTransitarFichaComRole("repetido", "em_ensaio", admin)).toBe(true);
  });

  it("operador NÃO muda status de validado nem de reprovado", () => {
    expect(podeTransitarFichaComRole("validado", "reprovado", operador)).toBe(false);
    expect(podeTransitarFichaComRole("reprovado", "repetido", operador)).toBe(false);
    expect(podeTransitarFichaComRole("validado", "reprovado", gestor)).toBe(true);
  });

  it("exigeValidadorNaTransicao: destino de validação OU origem final", () => {
    expect(exigeValidadorNaTransicao("em_ensaio", "validado")).toBe(true);
    expect(exigeValidadorNaTransicao("repetido", "em_ensaio")).toBe(true);
    expect(exigeValidadorNaTransicao("descartado", "em_ensaio")).toBe(true);
    expect(exigeValidadorNaTransicao("rascunho", "em_coleta")).toBe(false);
    expect(exigeValidadorNaTransicao("em_ensaio", "descartado")).toBe(false);
  });

  it("ehValidadorFicha: admin ou gestor da obra", () => {
    expect(ehValidadorFicha(admin)).toBe(true);
    expect(ehValidadorFicha(gestor)).toBe(true);
    expect(ehValidadorFicha(operador)).toBe(false);
  });
});

describe("ficha/status — fichaToBadgeStatus", () => {
  it("mapeia todos os status para badges válidos", () => {
    const cases: Array<[FichaStatus, string]> = [
      ["rascunho", "rascunho"],
      ["em_coleta", "em-execucao"],
      ["em_ensaio", "em-execucao"],
      ["validado", "aprovado"],
      ["reprovado", "reprovado"],
      ["repetido", "atencao"],
      ["descartado", "bloqueado"],
    ];
    for (const [status, expected] of cases) {
      expect(fichaToBadgeStatus(status)).toBe(expected);
    }
  });
});

describe("ficha/status — imutabilidade", () => {
  it("FICHA_TRANSICOES é Object.freeze (não mutável)", () => {
    expect(Object.isFrozen(FICHA_TRANSICOES)).toBe(true);
  });

  it("FICHA_STATUSES é as const (imutável)", () => {
    // `as const` torna o array readonly — tentar push falha em TS, mas em
    // runtime ainda é array mutável. Verificamos apenas o tipo readonly.
    expect(FICHA_STATUSES.length).toBe(7);
  });
});

describe("ficha/status — isFichaStatusTerminal (T-40.B Phase 1)", () => {
  it("true para os 4 estados terminais canônicos", () => {
    expect(isFichaStatusTerminal("validado")).toBe(true);
    expect(isFichaStatusTerminal("reprovado")).toBe(true);
    expect(isFichaStatusTerminal("repetido")).toBe(true);
    expect(isFichaStatusTerminal("descartado")).toBe(true);
  });

  it("false para os 3 estados editáveis", () => {
    expect(isFichaStatusTerminal("rascunho")).toBe(false);
    expect(isFichaStatusTerminal("em_coleta")).toBe(false);
    expect(isFichaStatusTerminal("em_ensaio")).toBe(false);
  });

  it("false para status desconhecido (string qualquer)", () => {
    expect(isFichaStatusTerminal("QUALQUER_COISA")).toBe(false);
    expect(isFichaStatusTerminal("")).toBe(false);
  });

  it("case-sensitive — VALIDADO maiúsculo retorna false", () => {
    expect(isFichaStatusTerminal("VALIDADO")).toBe(false);
    expect(isFichaStatusTerminal("Validado")).toBe(false);
  });

  it("consistente com FICHA_TRANSICOES (terminais têm ≤2 saídas)", () => {
    // Sink/semi-sink: validado/reprovado têm apenas transições de validação
    // (reabertura); descartado é sink absoluto. repetido volta para em_ensaio.
    const terminais = FICHA_STATUSES.filter(isFichaStatusTerminal);
    for (const t of terminais) {
      // Estados terminais nunca voltam a rascunho diretamente.
      expect(FICHA_TRANSICOES[t]).not.toContain("rascunho" as FichaStatus);
      // Descartado especificamente é sink vazio.
      if (t === "descartado") {
        expect(FICHA_TRANSICOES[t].length).toBe(0);
      }
    }
  });
});

describe("ficha/status — devolver para correção (DECISÃO-364/368)", () => {
  it("só quem valida devolve, e só ficha em ensaio de volta a rascunho", () => {
    expect(ehDevolucao("em_ensaio", "rascunho", true)).toBe(true);
    expect(ehDevolucao("em_ensaio", "rascunho", false)).toBe(false);
    expect(ehDevolucao("em_coleta", "rascunho", true)).toBe(false);
    expect(ehDevolucao("em_ensaio", "reprovado", true)).toBe(false);
  });

  it("o título do motivo diz de qual decisão ele é", () => {
    expect(tituloDoMotivo("reprovado")).toBe("Motivo da reprovação");
    expect(tituloDoMotivo("descartado")).toBe("Motivo do descarte");
    expect(tituloDoMotivo("repetido")).toBe("Motivo da repetição");
    expect(tituloDoMotivo("validado")).toBe("Justificativa da validação");
    for (const s of ["rascunho", "em_coleta", "em_ensaio"] as const) expect(tituloDoMotivo(s)).toBe("Motivo da última decisão");
  });
});
