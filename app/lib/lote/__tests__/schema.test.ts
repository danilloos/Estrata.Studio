import { describe, it, expect } from "vitest";
import {
  LOTE_FORM_SCHEMA,
  buildInsertPayload,
  LOTE_FILTER_VALUES,
  LOTE_FILTER_OPTIONS,
  isLoteFilterValue,
  toBadgeStatus,
} from "../schema";
import { LOTE_STATUSES, isLoteStatus } from "../status";

/**
 * Testes do schema zod do Lote de Usinagem (T-15).
 * Cobre: campos obrigatórios, tipos, validações (UUID, datas, números),
 * opcionais aceitando "" / undefined, helpers (buildInsertPayload,
 * filtros, typeguards) e compatibilidade com StatusBadge.
 */
describe("LOTE_FORM_SCHEMA", () => {
  const DOSAGEM_ID = "550e8400-e29b-41d4-a716-446655440000";
  const NFE_ID = "11111111-1111-1111-1111-111111111111";

  const valid = {
    ticket: "045820",
    data_usinagem: "2026-07-16",
    dosagem_id: DOSAGEM_ID,
    quantidade_usinada_t: 80.5,
  };

  it("aceita payload mínimo válido (só obrigatórios)", () => {
    const r = LOTE_FORM_SCHEMA.safeParse(valid);
    expect(r.success).toBe(true);
  });

  it("aceita payload completo com todos opcionais", () => {
    const r = LOTE_FORM_SCHEMA.safeParse({
      ...valid,
      usina: "Usina ABC-01",
      teor_ligante_aferido: 5.2,
      teor_rap_aferido: 15.0,
      temperatura_mistura: 155,
      temperatura_ambiente: 22,
      umidade_percent: 0.5,
      linha_usinagem: "Linha 2",
      placa_caminhao: "ABC1D23",
      rodovia: "BR-116",
      km: "142+500",
      nfe_id: NFE_ID,
      observacao: "Tudo confere",
    });
    expect(r.success).toBe(true);
  });

  // Obrigatórios --------------------------------------------------------

  it("rejeita ticket vazio", () => {
    const r = LOTE_FORM_SCHEMA.safeParse({ ...valid, ticket: "" });
    expect(r.success).toBe(false);
  });

  it("rejeita ticket muito longo (>50)", () => {
    const r = LOTE_FORM_SCHEMA.safeParse({ ...valid, ticket: "x".repeat(51) });
    expect(r.success).toBe(false);
  });

  it("rejeita data_usinagem vazia", () => {
    const r = LOTE_FORM_SCHEMA.safeParse({ ...valid, data_usinagem: "" });
    expect(r.success).toBe(false);
  });

  it("rejeita data_usinagem em formato brasileiro (dd/mm/aaaa)", () => {
    const r = LOTE_FORM_SCHEMA.safeParse({
      ...valid,
      data_usinagem: "16/07/2026",
    });
    expect(r.success).toBe(false);
  });

  it("rejeita data_usinagem inválida (mês 13)", () => {
    const r = LOTE_FORM_SCHEMA.safeParse({
      ...valid,
      data_usinagem: "2026-13-01",
    });
    expect(r.success).toBe(false);
  });

  it("rejeita dosagem_id vazio", () => {
    const r = LOTE_FORM_SCHEMA.safeParse({ ...valid, dosagem_id: "" });
    expect(r.success).toBe(false);
  });

  it("rejeita dosagem_id não-UUID", () => {
    const r = LOTE_FORM_SCHEMA.safeParse({
      ...valid,
      dosagem_id: "not-a-uuid",
    });
    expect(r.success).toBe(false);
  });

  it("rejeita quantidade_usinada_t = 0", () => {
    const r = LOTE_FORM_SCHEMA.safeParse({
      ...valid,
      quantidade_usinada_t: 0,
    });
    expect(r.success).toBe(false);
  });

  it("rejeita quantidade_usinada_t negativa", () => {
    const r = LOTE_FORM_SCHEMA.safeParse({
      ...valid,
      quantidade_usinada_t: -5,
    });
    expect(r.success).toBe(false);
  });

  it("rejeita quantidade_usinada_t acima do limite da coluna", () => {
    const r = LOTE_FORM_SCHEMA.safeParse({
      ...valid,
      quantidade_usinada_t: 1_000_000_000,
    });
    expect(r.success).toBe(false);
  });

  // Faixas numéricas (teores 0-100, temperaturas -50/200) ----------------

  it("rejeita teor_ligante_aferido > 100", () => {
    const r = LOTE_FORM_SCHEMA.safeParse({
      ...valid,
      teor_ligante_aferido: 150,
    });
    expect(r.success).toBe(false);
  });

  it("rejeita teor_ligante_aferido negativo", () => {
    const r = LOTE_FORM_SCHEMA.safeParse({
      ...valid,
      teor_ligante_aferido: -0.1,
    });
    expect(r.success).toBe(false);
  });

  it("aceita teor_ligante_aferido = 0 (limite inferior)", () => {
    const r = LOTE_FORM_SCHEMA.safeParse({
      ...valid,
      teor_ligante_aferido: 0,
    });
    expect(r.success).toBe(true);
  });

  it("rejeita teor_rap_aferido > 100", () => {
    const r = LOTE_FORM_SCHEMA.safeParse({
      ...valid,
      teor_rap_aferido: 101,
    });
    expect(r.success).toBe(false);
  });

  it("rejeita temperatura_mistura > 200", () => {
    const r = LOTE_FORM_SCHEMA.safeParse({
      ...valid,
      temperatura_mistura: 201,
    });
    expect(r.success).toBe(false);
  });

  it("rejeita temperatura_ambiente < -50", () => {
    const r = LOTE_FORM_SCHEMA.safeParse({
      ...valid,
      temperatura_ambiente: -51,
    });
    expect(r.success).toBe(false);
  });

  it("aceita temperatura_ambiente = -5 (faixa normal em região fria)", () => {
    const r = LOTE_FORM_SCHEMA.safeParse({
      ...valid,
      temperatura_ambiente: -5,
    });
    expect(r.success).toBe(true);
  });

  // Opcionais com string vazia -------------------------------------------

  it("aceita strings opcionais como '' (normalizadas para undefined)", () => {
    const r = LOTE_FORM_SCHEMA.safeParse({
      ...valid,
      usina: "",
      placa_caminhao: "",
      rodovia: "",
      km: "",
      observacao: "",
      nfe_id: "",
    });
    expect(r.success).toBe(true);
    // T-107 spawn (fix 2026-09-22): assertion de VALOR, não só success —
    // o `.or(z.literal("").transform(...))` antigo nunca disparava (o
    // schema-base aceita "" sem .min(1)) e "" ia pro banco como "".
    if (r.success) {
      expect(r.data.usina).toBeUndefined();
      expect(r.data.placa_caminhao).toBeUndefined();
      expect(r.data.rodovia).toBeUndefined();
      expect(r.data.km).toBeUndefined();
    }
  });

  it("REGRESSÃO T-107 spawn: '' nos 4 campos de texto livre não chega ao payload (vira null)", () => {
    const r = LOTE_FORM_SCHEMA.safeParse({
      ...valid,
      usina: "",
      placa_caminhao: "",
      rodovia: "",
      km: "",
    });
    expect(r.success).toBe(true);
    if (r.success) {
      const payload = buildInsertPayload(r.data, "obra-1");
      expect(payload.usina).toBeNull();
      expect(payload.placa_caminhao).toBeNull();
      expect(payload.rodovia).toBeNull();
      expect(payload.km).toBeNull();
    }
  });

  it("rejeita observacao muito longa (>2000)", () => {
    const r = LOTE_FORM_SCHEMA.safeParse({
      ...valid,
      observacao: "x".repeat(2001),
    });
    expect(r.success).toBe(false);
  });

  it("rejeita nfe_id não-UUID", () => {
    const r = LOTE_FORM_SCHEMA.safeParse({
      ...valid,
      nfe_id: "not-a-uuid",
    });
    expect(r.success).toBe(false);
  });

  // ---- T-21: pilha_id (FK → estoque_pilha) ----

  it("aceita pilha_id UUID válido (T-21)", () => {
    const r = LOTE_FORM_SCHEMA.safeParse({
      ...valid,
      pilha_id: "550e8400-e29b-41d4-a716-446655440099",
    });
    expect(r.success).toBe(true);
    if (r.success) {
      expect(r.data.pilha_id).toBe("550e8400-e29b-41d4-a716-446655440099");
    }
  });

  it("string vazia em pilha_id normaliza para undefined (T-21)", () => {
    const r = LOTE_FORM_SCHEMA.safeParse({
      ...valid,
      pilha_id: "",
    });
    expect(r.success).toBe(true);
    if (r.success) {
      expect(r.data.pilha_id).toBeUndefined();
    }
  });

  it("rejeita pilha_id não-UUID (T-21)", () => {
    const r = LOTE_FORM_SCHEMA.safeParse({
      ...valid,
      pilha_id: "not-a-uuid",
    });
    expect(r.success).toBe(false);
  });
});

describe("buildInsertPayload", () => {
  const DOSAGEM_ID = "550e8400-e29b-41d4-a716-446655440000";
  const OBRA_ID = "obra-1";

  it("mescla valores validados + obra_id, status default 'rascunho'", () => {
    const payload = buildInsertPayload(
      {
        ticket: "045820",
        data_usinagem: "2026-07-16",
        dosagem_id: DOSAGEM_ID,
        quantidade_usinada_t: 80,
      },
      OBRA_ID
    );
    expect(payload).toEqual({
      ticket: "045820",
      data_usinagem: "2026-07-16",
      dosagem_id: DOSAGEM_ID,
      quantidade_usinada_t: 80,
      obra_id: OBRA_ID,
      usina: null,
      usina_id: null,
      teor_ligante_aferido: null,
      teor_rap_aferido: null,
      temperatura_mistura: null,
      temperatura_ambiente: null,
      umidade_percent: null,
      linha_usinagem: null,
      placa_caminhao: null,
      rodovia: null,
      km: null,
      nfe_id: null,
      pilha_id: null,
      observacao: null,
      status: "rascunho",
    });
  });

  it("preserva opcionais não-vazios do form", () => {
    const payload = buildInsertPayload(
      {
        ticket: "045820",
        data_usinagem: "2026-07-16",
        dosagem_id: DOSAGEM_ID,
        quantidade_usinada_t: 80,
        usina: "Usina ABC",
        teor_ligante_aferido: 5.2,
        teor_rap_aferido: 15,
      },
      OBRA_ID
    );
    expect(payload.usina).toBe("Usina ABC");
    expect(payload.teor_ligante_aferido).toBe(5.2);
    expect(payload.teor_rap_aferido).toBe(15);
  });

  it("T-107: preserva umidade_percent e linha_usinagem quando informados", () => {
    const payload = buildInsertPayload(
      {
        ticket: "045820",
        data_usinagem: "2026-07-16",
        dosagem_id: DOSAGEM_ID,
        quantidade_usinada_t: 80,
        umidade_percent: 0.5,
        linha_usinagem: "Linha 2",
      },
      OBRA_ID
    );
    expect(payload.umidade_percent).toBe(0.5);
    expect(payload.linha_usinagem).toBe("Linha 2");
  });
});

describe("T-107 — umidade_percent e linha_usinagem (PDF ENG PAV §2.5)", () => {
  const DOSAGEM_ID = "550e8400-e29b-41d4-a716-446655440000";
  const valid = {
    ticket: "045820",
    data_usinagem: "2026-07-16",
    dosagem_id: DOSAGEM_ID,
    quantidade_usinada_t: 80.5,
  };

  it("aceita umidade_percent nos limites 0 e 100", () => {
    expect(
      LOTE_FORM_SCHEMA.safeParse({ ...valid, umidade_percent: 0 }).success
    ).toBe(true);
    expect(
      LOTE_FORM_SCHEMA.safeParse({ ...valid, umidade_percent: 100 }).success
    ).toBe(true);
  });

  it("rejeita umidade_percent fora de 0-100", () => {
    expect(
      LOTE_FORM_SCHEMA.safeParse({ ...valid, umidade_percent: -0.1 }).success
    ).toBe(false);
    expect(
      LOTE_FORM_SCHEMA.safeParse({ ...valid, umidade_percent: 100.1 }).success
    ).toBe(false);
  });

  it("linha_usinagem aceita texto livre até 60 caracteres", () => {
    expect(
      LOTE_FORM_SCHEMA.safeParse({ ...valid, linha_usinagem: "Linha 2" })
        .success
    ).toBe(true);
    expect(
      LOTE_FORM_SCHEMA.safeParse({
        ...valid,
        linha_usinagem: "L".repeat(60),
      }).success
    ).toBe(true);
  });

  it("rejeita linha_usinagem acima de 60 caracteres", () => {
    const r = LOTE_FORM_SCHEMA.safeParse({
      ...valid,
      linha_usinagem: "L".repeat(61),
    });
    expect(r.success).toBe(false);
  });

  it("string vazia em linha_usinagem normaliza para undefined", () => {
    const r = LOTE_FORM_SCHEMA.safeParse({ ...valid, linha_usinagem: "" });
    expect(r.success).toBe(true);
    if (r.success) expect(r.data.linha_usinagem).toBeUndefined();
  });

  it("ambos são opcionais — payload mínimo continua válido", () => {
    expect(LOTE_FORM_SCHEMA.safeParse(valid).success).toBe(true);
  });
});

describe("status helpers", () => {
  it("LOTE_STATUSES expõe 4 status canônicos do enum DB", () => {
    expect(LOTE_STATUSES).toEqual([
      "rascunho",
      "valido",
      "bloqueado",
      "liberado",
    ]);
  });

  it("isLoteStatus aceita status canônicos", () => {
    expect(isLoteStatus("rascunho")).toBe(true);
    expect(isLoteStatus("valido")).toBe(true);
    expect(isLoteStatus("bloqueado")).toBe(true);
    expect(isLoteStatus("liberado")).toBe(true);
  });

  it("isLoteStatus rejeita strings arbitrárias", () => {
    expect(isLoteStatus("atencao")).toBe(false); // atenção é derivado, não persistido
    expect(isLoteStatus("")).toBe(false);
    expect(isLoteStatus("outro")).toBe(false);
  });
});

describe("filters + typeguards", () => {
  it("LOTE_FILTER_VALUES inclui 'todos' + 4 status", () => {
    expect(LOTE_FILTER_VALUES).toEqual([
      "todos",
      "rascunho",
      "valido",
      "bloqueado",
      "liberado",
    ]);
  });

  it("LOTE_FILTER_OPTIONS tem labels pt-BR", () => {
    const labels = LOTE_FILTER_OPTIONS.map((o) => o.label);
    expect(labels).toEqual([
      "Todos",
      "Rascunho",
      "Válido",
      "Bloqueado",
      "Liberado",
    ]);
  });

  it("isLoteFilterValue aceita 'todos' + status", () => {
    expect(isLoteFilterValue("todos")).toBe(true);
    expect(isLoteFilterValue("rascunho")).toBe(true);
    expect(isLoteFilterValue("liberado")).toBe(true);
  });

  it("isLoteFilterValue rejeita 'atencao' (não persistido)", () => {
    expect(isLoteFilterValue("atencao")).toBe(false);
  });
});

describe("toBadgeStatus", () => {
  it("status do lote são 1:1 compatíveis com StatusBadgeStatus", () => {
    // Os 4 status do enum DB são literalmente StatusBadgeStatus válidos.
    expect(toBadgeStatus("rascunho")).toBe("rascunho");
    expect(toBadgeStatus("valido")).toBe("valido");
    expect(toBadgeStatus("bloqueado")).toBe("bloqueado");
    expect(toBadgeStatus("liberado")).toBe("liberado");
  });
});
