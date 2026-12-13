import { describe, it, expect } from "vitest";
import {
  LOTE_STATUSES,
  LOTE_TRANSICOES,
  TRANSICOES_COM_JUSTIFICATIVA,
  ACAO_LABEL,
  isLoteStatus,
  isTransicaoPermitida,
  exigeJustificativa,
  type LoteStatus,
} from "../status";

/**
 * Testes da máquina de estados do lote (T-16.x).
 *
 * Cobre:
 *   - Enum canônico (LOTE_STATUSES) e typeguard (isLoteStatus)
 *   - Tabela de transições (LOTE_TRANSICOES) — fluxo permitido/bloqueado
 *   - Transições com justificativa (TRANSICOES_COM_JUSTIFICATIVA)
 *   - Helpers (isTransicaoPermitida, exigeJustificativa)
 *   - Rótulos pt-BR das ações (ACAO_LABEL)
 *
 * Máquina canônica (definida em lib/lote/status.ts):
 *   rascunho  → valido, bloqueado
 *   valido    → bloqueado
 *   bloqueado → valido, liberado
 *   liberado  → (terminal)
 */
describe("LOTE_STATUSES / isLoteStatus", () => {
  it("expõe os 4 status canônicos na ordem de exibição", () => {
    expect(LOTE_STATUSES).toEqual([
      "rascunho",
      "valido",
      "bloqueado",
      "liberado",
    ]);
  });

  it.each(["rascunho", "valido", "bloqueado", "liberado"] as const)(
    "isLoteStatus(%s) → true",
    (s) => {
      expect(isLoteStatus(s)).toBe(true);
    }
  );

  it.each([
    "",
    "rascunho ",
    "RASCUNHO",
    "atencao",
    "pending",
    "draft",
    "valid",
    "blocked",
    "released",
    "conforme",
  ])("isLoteStatus(%p) → false (string arbitrária)", (s) => {
    expect(isLoteStatus(s)).toBe(false);
  });
});

describe("LOTE_TRANSICOES — máquina de estados", () => {
  it("rascunho pode ir para valido OU bloqueado", () => {
    expect(LOTE_TRANSICOES.rascunho).toEqual(["valido", "bloqueado"]);
  });

  it("valido só pode ir para bloqueado", () => {
    expect(LOTE_TRANSICOES.valido).toEqual(["bloqueado"]);
  });

  it("bloqueado pode ir para valido OU liberado", () => {
    expect(LOTE_TRANSICOES.bloqueado).toEqual(["valido", "liberado"]);
  });

  it("liberado é terminal (sem transições)", () => {
    expect(LOTE_TRANSICOES.liberado).toEqual([]);
  });

  it("é imutável (Object.freeze)", () => {
    expect(Object.isFrozen(LOTE_TRANSICOES)).toBe(true);
    expect(Object.isFrozen(LOTE_TRANSICOES.rascunho)).toBe(true);
    expect(Object.isFrozen(LOTE_TRANSICOES.valido)).toBe(true);
    expect(Object.isFrozen(LOTE_TRANSICOES.bloqueado)).toBe(true);
    expect(Object.isFrozen(LOTE_TRANSICOES.liberado)).toBe(true);
  });
});

describe("isTransicaoPermitida", () => {
  // Tabela canônica — todas as transições permitidas (de → para)
  const PERMITIDAS: Array<[LoteStatus, LoteStatus]> = [
    ["rascunho", "valido"],
    ["rascunho", "bloqueado"],
    ["valido", "bloqueado"],
    ["bloqueado", "valido"],
    ["bloqueado", "liberado"],
  ];

  it.each(PERMITIDAS)(
    "permite: %s → %s",
    (de, para) => {
      expect(isTransicaoPermitida(de, para)).toBe(true);
    }
  );

  // Transições proibidas — cobre "voltar", "pular", "terminal→qualquer"
  const PROIBIDAS: Array<[LoteStatus, LoteStatus]> = [
    // Voltar para rascunho (impraticável)
    ["valido", "rascunho"],
    ["bloqueado", "rascunho"],
    ["liberado", "rascunho"],
    // Pular estados (bypass da checagem do motor)
    ["rascunho", "liberado"],
    // Liberado é terminal
    ["liberado", "valido"],
    ["liberado", "bloqueado"],
    ["liberado", "liberado"],
    // Self-transitions (não fazem sentido)
    ["rascunho", "rascunho"],
    ["valido", "valido"],
    ["bloqueado", "bloqueado"],
    // valido → liberado (precisaria passar pelo bloqueado)
    ["valido", "liberado"],
  ];

  it.each(PROIBIDAS)(
    "proíbe: %s → %s",
    (de, para) => {
      expect(isTransicaoPermitida(de, para)).toBe(false);
    }
  );
});

describe("TRANSICOES_COM_JUSTIFICATIVA / exigeJustificativa", () => {
  it("contém exatamente as 3 transições que exigem motivação técnica", () => {
    expect([...TRANSICOES_COM_JUSTIFICATIVA].sort()).toEqual(
      [
        "rascunho→bloqueado",
        "valido→bloqueado",
        "bloqueado→liberado",
      ].sort()
    );
  });

  it.each([
    ["rascunho", "bloqueado"],
    ["valido", "bloqueado"],
    ["bloqueado", "liberado"],
  ] as const)("exigeJustificativa(%s → %s) → true", (de, para) => {
    expect(exigeJustificativa(de, para)).toBe(true);
  });

  it.each([
    ["rascunho", "valido"],
    ["bloqueado", "valido"],
  ] as const)("exigeJustificativa(%s → %s) → false (OK não motiva)", (de, para) => {
    expect(exigeJustificativa(de, para)).toBe(false);
  });

  it("exigeJustificativa para transições proibidas → false (não chega a validar)", () => {
    // Mesmo que a transição seja proibida pela máquina, exigeJustificativa
    // responde só pelo conjunto — caller deve checar isTransicaoPermitida
    // ANTES de chegar aqui. Como a transição nunca será executada, o valor
    // retornado é irrelevante, mas garantimos consistência: só as 3 canônicas
    // estão no set.
    expect(exigeJustificativa("rascunho", "liberado")).toBe(false);
    expect(exigeJustificativa("liberado", "valido")).toBe(false);
  });

  // P4 — gate bloquear_lote (destino "bloqueado", cobre as 2 origens).
  describe("gate bloquear_lote (P4)", () => {
    it("destino=bloqueado com gate.exigeJustificativa=false: gate vence o hardcoded", () => {
      expect(exigeJustificativa("rascunho", "bloqueado", { exigeJustificativa: false })).toBe(false);
      expect(exigeJustificativa("valido", "bloqueado", { exigeJustificativa: false })).toBe(false);
    });

    it("destino=bloqueado sem gate: cai no hardcoded (true)", () => {
      expect(exigeJustificativa("rascunho", "bloqueado")).toBe(true);
    });

    it("bloqueado→liberado ignora gate (não é a ação 'bloquear')", () => {
      expect(exigeJustificativa("bloqueado", "liberado", { exigeJustificativa: false })).toBe(true);
    });
  });
});

describe("ACAO_LABEL — rótulos pt-BR", () => {
  it("expõe rótulo para cada status do enum", () => {
    for (const s of LOTE_STATUSES) {
      expect(ACAO_LABEL[s]).toBeTruthy();
      expect(typeof ACAO_LABEL[s]).toBe("string");
    }
  });

  it("é imutável (Object.freeze)", () => {
    expect(Object.isFrozen(ACAO_LABEL)).toBe(true);
  });

  it("rascunho → 'Reabrir rascunho'", () => {
    expect(ACAO_LABEL.rascunho).toBe("Reabrir rascunho");
  });

  it("bloqueado → 'Bloquear lote' (imperativo)", () => {
    expect(ACAO_LABEL.bloqueado).toBe("Bloquear lote");
  });

  it("liberado → 'Liberar lote'", () => {
    expect(ACAO_LABEL.liberado).toBe("Liberar lote");
  });
});
