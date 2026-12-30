import { describe, it, expect } from "vitest";
import {
  TRECHO_BASE_FIELDS,
  TRECHO_CADASTRO_SCHEMA,
  buildTrechoInsert,
  buildTrechoCadastroInsert,
  buildPointGeom,
} from "../schema";
import {
  APLICACAO_FORM_SCHEMA,
  buildAplicacaoInsert,
  parseAplicacaoFilters,
  APLICACAO_KPIS_ZERO,
  MOTIVO_APLICACAO_FILTER_OPTIONS,
  type AplicacaoFormValues,
} from "../aplicacao/schema";
import {
  PRODUCAO_ETAPA_FORM_SCHEMA,
  buildProducaoInsert,
  PRODUCAO_KPIS_ZERO,
  ETAPA_SERVICO_FILTER_OPTIONS,
  type ProducaoEtapaFormValues,
} from "../producao/schema";
import { PERIODO_MEDICAO_CREATE_SCHEMA } from "../periodo/schema";
import { rotuloAreaTotal } from "../aplicacao/schema";

describe("rotuloAreaTotal (T-250 6d: área só das fechadas; aberta não soma zero)", () => {
  it("só fechadas: o total", () => {
    expect(rotuloAreaTotal({ total_aplicacoes: 1, area_total_m2: 120, massa_total_t: 60, espessura_media_mm: 50, aplicacoes_em_aberto: 0 })).toBe("120 m²");
  });
  it("fechadas e abertas: o total das fechadas + quantas em aberto", () => {
    expect(rotuloAreaTotal({ total_aplicacoes: 2, area_total_m2: 120, massa_total_t: 60, espessura_media_mm: 50, aplicacoes_em_aberto: 1 })).toBe("120 m² + 1 em aberto");
  });
  it("só abertas: sem medida ainda ('—'), nunca 0 m²", () => {
    expect(rotuloAreaTotal({ total_aplicacoes: 2, area_total_m2: 0, massa_total_t: 60, espessura_media_mm: 50, aplicacoes_em_aberto: 2 })).toBe("— (2 em aberto)");
  });
});

/**
 * Testes do schema zod do Trecho compartilhado (T-28 + T-29 foundation).
 * Cobre: TRECHO_BASE_FIELDS, APLICACAO_FORM_SCHEMA, PRODUCAO_ETAPA_FORM_SCHEMA,
 * builders, filtros, KPIs zero.
 */

const LOTE_ID = "550e8400-e29b-41d4-a716-446655440000";
const USINA_ID = "11111111-1111-1111-1111-111111111111";
const PERIODO_ID = "22222222-2222-2222-2222-222222222222";
const EMPREITEIRA_ID = "33333333-3333-3333-3333-333333333333";
const OBRA_ID = "44444444-4444-4444-4444-444444444444";

const baseTrecho = {
  rodovia: "BR-116",
  km_inicial: 100,
  km_final: 100.5,
  sentido: "crescente",
  pista: "principal",
  faixa: "faixa_1",
  latitude: -23.5,
  longitude: -46.6,
};

// ---------------------------------------------------------------------------
// buildPointGeom — helper de GeoJSON
// ---------------------------------------------------------------------------
describe("buildPointGeom", () => {
  it("constrói Point GeoJSON com [lng, lat] (convenção GeoJSON)", () => {
    const g = buildPointGeom(-23.5, -46.6);
    expect(g).toEqual({
      type: "Point",
      coordinates: [-46.6, -23.5],
    });
  });

  it("tem tipo 'Point' literal", () => {
    expect(buildPointGeom(0, 0).type).toBe("Point");
  });
});

// ---------------------------------------------------------------------------
// TRECHO_BASE_FIELDS
// ---------------------------------------------------------------------------
describe("TRECHO_BASE_FIELDS", () => {
  it("aceita payload base completo válido", () => {
    const r = TRECHO_BASE_FIELDS.safeParse(baseTrecho);
    expect(r.success).toBe(true);
  });

  it("rejeita rodovia vazia", () => {
    const r = TRECHO_BASE_FIELDS.safeParse({ ...baseTrecho, rodovia: "" });
    expect(r.success).toBe(false);
  });

  it("rejeita km negativo", () => {
    const r = TRECHO_BASE_FIELDS.safeParse({
      ...baseTrecho,
      km_inicial: -1,
    });
    expect(r.success).toBe(false);
  });

  it("rejeita latitude fora de [-90, 90]", () => {
    const r = TRECHO_BASE_FIELDS.safeParse({
      ...baseTrecho,
      latitude: 91,
    });
    expect(r.success).toBe(false);
  });

  it("rejeita longitude fora de [-180, 180]", () => {
    const r = TRECHO_BASE_FIELDS.safeParse({
      ...baseTrecho,
      longitude: 200,
    });
    expect(r.success).toBe(false);
  });

  it("rejeita sentido inválido", () => {
    const r = TRECHO_BASE_FIELDS.safeParse({
      ...baseTrecho,
      sentido: "nordeste",
    });
    expect(r.success).toBe(false);
  });

  // NOTA: km_final < km_inicial NÃO é rejeitado por TRECHO_BASE_FIELDS puro
  // (refine é aplicado nos schemas finais). Apenas verifica que o base aceita.
  it("NÃO valida km_final >= km_inicial (refine é no schema final)", () => {
    const r = TRECHO_BASE_FIELDS.safeParse({
      ...baseTrecho,
      km_inicial: 200,
      km_final: 100,
    });
    // Base é ZodObject puro — refine é externo.
    expect(r.success).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// APLICACAO_FORM_SCHEMA (T-28)
// ---------------------------------------------------------------------------
const validAplicacao = {
  ...baseTrecho,
  lote_id: LOTE_ID,
  usina_id: USINA_ID,
  data_aplicacao: "2026-07-29",
  motivo_aplicacao: "manutencao_corretiva",
  espessura_mm: 50,
  area_m2: 1000,
  quantidade_t: 25,
  temperatura_c: 150,
  observacao: "observação livre",
} as unknown as AplicacaoFormValues;

describe("APLICACAO_FORM_SCHEMA", () => {
  it("aceita payload completo válido", () => {
    const r = APLICACAO_FORM_SCHEMA.safeParse(validAplicacao);
    expect(r.success).toBe(true);
  });

  it("aceita payload sem opcionais (lote_id, usina_id, temperatura_c, observacao)", () => {
    const r = APLICACAO_FORM_SCHEMA.safeParse({
      rodovia: "BR-116",
      km_inicial: 100,
      km_final: 100.5,
      sentido: "crescente",
      pista: "principal",
      faixa: "faixa_1",
      latitude: -23.5,
      longitude: -46.6,
      data_aplicacao: "2026-07-29",
      motivo_aplicacao: "conservacao_especial_programada",
      espessura_mm: 50,
      area_m2: 1000,
      quantidade_t: 25,
    });
    expect(r.success).toBe(true);
  });

  it("aceita strings vazias para lote_id/usina_id (transformadas p/ undefined)", () => {
    const r = APLICACAO_FORM_SCHEMA.safeParse({
      ...validAplicacao,
      lote_id: "",
      usina_id: "",
    });
    expect(r.success).toBe(true);
  });

  it("rejeita motivo_aplicacao fora do enum", () => {
    const r = APLICACAO_FORM_SCHEMA.safeParse({
      ...validAplicacao,
      motivo_aplicacao: "preventiva",
    });
    expect(r.success).toBe(false);
  });

  it("rejeita espessura_mm = 0 (deve ser > 0)", () => {
    const r = APLICACAO_FORM_SCHEMA.safeParse({
      ...validAplicacao,
      espessura_mm: 0,
    });
    expect(r.success).toBe(false);
  });

  it("rejeita data_aplicacao fora de ISO YYYY-MM-DD", () => {
    const r = APLICACAO_FORM_SCHEMA.safeParse({
      ...validAplicacao,
      data_aplicacao: "29/07/2026",
    });
    expect(r.success).toBe(false);
  });

  it("rejeita km_final < km_inicial (CHECK trecho_km_consistent)", () => {
    const r = APLICACAO_FORM_SCHEMA.safeParse({
      ...validAplicacao,
      km_inicial: 200,
      km_final: 100,
    });
    expect(r.success).toBe(false);
  });

  it("aceita km_final == km_inicial (trecho pontual)", () => {
    const r = APLICACAO_FORM_SCHEMA.safeParse({
      ...validAplicacao,
      km_inicial: 100,
      km_final: 100,
    });
    expect(r.success).toBe(true);
  });

  it("rejeita quantidade_t = 0", () => {
    const r = APLICACAO_FORM_SCHEMA.safeParse({
      ...validAplicacao,
      quantidade_t: 0,
    });
    expect(r.success).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// PRODUCAO_ETAPA_FORM_SCHEMA (T-29)
// ---------------------------------------------------------------------------
const validProducao = {
  ...baseTrecho,
  periodo_medicao_id: PERIODO_ID,
  empreiteira_id: EMPREITEIRA_ID,
  etapa_servico: "base_pavimentacao",
  quantidade: 1000,
  unidade: "m3",
  valor_unitario: 50,
} as unknown as ProducaoEtapaFormValues;

describe("PRODUCAO_ETAPA_FORM_SCHEMA", () => {
  it("aceita payload completo válido", () => {
    const r = PRODUCAO_ETAPA_FORM_SCHEMA.safeParse(validProducao);
    expect(r.success).toBe(true);
  });

  it("aceita etapa_servico='outro' com etapa_outro_descricao preenchido", () => {
    const r = PRODUCAO_ETAPA_FORM_SCHEMA.safeParse({
      ...validProducao,
      etapa_servico: "outro",
      etapa_outro_descricao: "Drenagem profunda",
    });
    expect(r.success).toBe(true);
  });

  it("rejeita etapa_servico='outro' sem etapa_outro_descricao", () => {
    const r = PRODUCAO_ETAPA_FORM_SCHEMA.safeParse({
      ...validProducao,
      etapa_servico: "outro",
      etapa_outro_descricao: "",
    });
    expect(r.success).toBe(false);
  });

  it("rejeita unidade fora do enum (m3/m2/t/ml)", () => {
    const r = PRODUCAO_ETAPA_FORM_SCHEMA.safeParse({
      ...validProducao,
      unidade: "kg",
    });
    expect(r.success).toBe(false);
  });

  it("rejeita periodo_medicao_id inválido (não-UUID)", () => {
    const r = PRODUCAO_ETAPA_FORM_SCHEMA.safeParse({
      ...validProducao,
      periodo_medicao_id: "nao-uuid",
    });
    expect(r.success).toBe(false);
  });

  it("rejeita quantidade <= 0", () => {
    const r = PRODUCAO_ETAPA_FORM_SCHEMA.safeParse({
      ...validProducao,
      quantidade: -1,
    });
    expect(r.success).toBe(false);
  });

  it("rejeita km_final < km_inicial (refine trechoKmRefine)", () => {
    const r = PRODUCAO_ETAPA_FORM_SCHEMA.safeParse({
      ...validProducao,
      km_inicial: 200,
      km_final: 100,
    });
    expect(r.success).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// Builders
// ---------------------------------------------------------------------------
describe("buildTrechoInsert", () => {
  it("constrói payload com geom + lat/lng + obra_id", () => {
    const payload = buildTrechoInsert(
      {
        rodovia: "BR-116",
        km_inicial: 100,
        km_final: 100.5,
        sentido: "crescente",
        pista: "principal",
        faixa: "faixa_1",
        latitude: -23.5,
        longitude: -46.6,
      },
      OBRA_ID
    );
    expect(payload.rodovia).toBe("BR-116");
    expect(payload.obra_id).toBe(OBRA_ID);
    expect(payload.latitude).toBe(-23.5);
    expect(payload.longitude).toBe(-46.6);
    expect(payload.geom).toEqual({
      type: "Point",
      coordinates: [-46.6, -23.5],
    });
  });
});

describe("buildAplicacaoInsert", () => {
  it("constrói payload com trecho_id + obra_id + lote_id/usina_id", () => {
    const payload = buildAplicacaoInsert(validAplicacao, "trecho-123", OBRA_ID);
    expect(payload.trecho_id).toBe("trecho-123");
    expect(payload.obra_id).toBe(OBRA_ID);
    expect(payload.lote_id).toBe(LOTE_ID);
    expect(payload.usina_id).toBe(USINA_ID);
    expect(payload.motivo_aplicacao).toBe("manutencao_corretiva");
  });
});

describe("buildProducaoInsert", () => {
  it("constrói payload com etapa_outro_descricao null quando etapa ≠ 'outro'", () => {
    const payload = buildProducaoInsert(
      validProducao,
      "trecho-456",
      OBRA_ID
    );
    expect(payload.trecho_id).toBe("trecho-456");
    expect(payload.etapa_outro_descricao).toBeNull();
  });

  it("preserva etapa_outro_descricao quando etapa = 'outro'", () => {
    const payload = buildProducaoInsert(
      {
        ...validProducao,
        etapa_servico: "outro",
        etapa_outro_descricao: "Drenagem",
      },
      "trecho-456",
      OBRA_ID
    );
    expect(payload.etapa_outro_descricao).toBe("Drenagem");
  });
});

// ---------------------------------------------------------------------------
// Filtros
// ---------------------------------------------------------------------------
describe("parseAplicacaoFilters", () => {
  it("retorna defaults quando searchParams vazio", () => {
    expect(parseAplicacaoFilters({})).toEqual({
      dataInicio: null,
      dataFim: null,
      usinaId: null,
      motivo: null,
    });
  });

  it("parseia dataInicio/dataFim ISO válidas", () => {
    const f = parseAplicacaoFilters({
      dataInicio: "2026-07-01",
      dataFim: "2026-07-31",
    });
    expect(f.dataInicio).toBe("2026-07-01");
    expect(f.dataFim).toBe("2026-07-31");
  });

  it("rejeita data ISO inválida silenciosamente", () => {
    const f = parseAplicacaoFilters({ dataInicio: "29/07/2026" });
    expect(f.dataInicio).toBeNull();
  });

  it("parseia motivo válido", () => {
    const f = parseAplicacaoFilters({ motivo: "manutencao_corretiva" });
    expect(f.motivo).toBe("manutencao_corretiva");
  });

  it("rejeita motivo inválido silenciosamente", () => {
    const f = parseAplicacaoFilters({ motivo: "preventiva" });
    expect(f.motivo).toBeNull();
  });

  it("parseia usinaId UUID válido", () => {
    const f = parseAplicacaoFilters({ usinaId: USINA_ID });
    expect(f.usinaId).toBe(USINA_ID);
  });

  it("rejeita usinaId não-UUID silenciosamente", () => {
    const f = parseAplicacaoFilters({ usinaId: "nao-uuid" });
    expect(f.usinaId).toBeNull();
  });

  it("lida com valor como array (Next.js searchParams)", () => {
    const f = parseAplicacaoFilters({
      motivo: ["manutencao_corretiva", "ampliacao_capacidade"],
    });
    expect(f.motivo).toBe("manutencao_corretiva");
  });
});

// ---------------------------------------------------------------------------
// KPIs zero
// ---------------------------------------------------------------------------
describe("Constantes ZERO", () => {
  it("APLICACAO_KPIS_ZERO tem 5 campos numéricos zerados (T-250 6d: + aplicações em aberto)", () => {
    expect(APLICACAO_KPIS_ZERO).toEqual({
      total_aplicacoes: 0,
      area_total_m2: 0,
      massa_total_t: 0,
      espessura_media_mm: 0,
      aplicacoes_em_aberto: 0,
    });
  });

  it("PRODUCAO_KPIS_ZERO tem 4 unidades zeradas no mapa", () => {
    expect(PRODUCAO_KPIS_ZERO.quantidade_total).toEqual({
      m3: 0,
      m2: 0,
      t: 0,
      ml: 0,
    });
    expect(PRODUCAO_KPIS_ZERO.valor_total).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// Filtros SegmentedControl
// ---------------------------------------------------------------------------
describe("Filtros SegmentedControl", () => {
  it("ETAPA_SERVICO_FILTER_OPTIONS tem 'todos' + 8 etapas = 9 opções", () => {
    expect(ETAPA_SERVICO_FILTER_OPTIONS).toHaveLength(9);
    expect(ETAPA_SERVICO_FILTER_OPTIONS[0]).toEqual({
      value: "todos",
      label: "Todas",
    });
  });

  it("MOTIVO_APLICACAO_FILTER_OPTIONS tem 'todos' + 3 motivos = 4 opções", () => {
    expect(MOTIVO_APLICACAO_FILTER_OPTIONS).toHaveLength(4);
    expect(MOTIVO_APLICACAO_FILTER_OPTIONS[0]).toEqual({
      value: "todos",
      label: "Todos",
    });
  });
});

// ---------------------------------------------------------------------------
// PERIODO_MEDICAO_CREATE_SCHEMA (T-29.D)
// ---------------------------------------------------------------------------
describe("PERIODO_MEDICAO_CREATE_SCHEMA", () => {
  const EMPREITEIRA_ID = "33333333-3333-3333-3333-333333333333";

  it("aceita payload válido", () => {
    const r = PERIODO_MEDICAO_CREATE_SCHEMA.safeParse({
      mes_referencia: "2026-07-01",
      empreiteira_id: EMPREITEIRA_ID,
    });
    expect(r.success).toBe(true);
  });

  it("rejeita mes_referencia fora do formato YYYY-MM-DD", () => {
    const r = PERIODO_MEDICAO_CREATE_SCHEMA.safeParse({
      mes_referencia: "07/2026",
      empreiteira_id: EMPREITEIRA_ID,
    });
    expect(r.success).toBe(false);
  });

  it("rejeita empreiteira_id não-UUID", () => {
    const r = PERIODO_MEDICAO_CREATE_SCHEMA.safeParse({
      mes_referencia: "2026-07-01",
      empreiteira_id: "não-uuid",
    });
    expect(r.success).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// TRECHO_CADASTRO_SCHEMA (funil Control, 2026-08-24) — linear vs pontual
// ---------------------------------------------------------------------------

describe("TRECHO_CADASTRO_SCHEMA", () => {
  const pontualBase = {
    tipo: "pontual",
    rodovia: "BR-116",
    km_inicial: 42,
    latitude: -23.5,
    longitude: -46.6,
  };

  const linearBase = {
    ...pontualBase,
    tipo: "linear",
    km_final: 42.5,
    sentido: "crescente",
    pista: "principal",
    faixa: "faixa_1",
  };

  it("aceita pontual sem km_final/sentido/pista/faixa", () => {
    const r = TRECHO_CADASTRO_SCHEMA.safeParse(pontualBase);
    expect(r.success).toBe(true);
  });

  it("aceita linear completo", () => {
    const r = TRECHO_CADASTRO_SCHEMA.safeParse(linearBase);
    expect(r.success).toBe(true);
  });

  // P-14: a coluna é numeric(10,3); km absurdo caía no erro genérico do banco.
  it.each(["km_inicial", "km_final"] as const)("rejeita %s acima do teto com frase própria", (campo) => {
    const r = TRECHO_CADASTRO_SCHEMA.safeParse({ ...linearBase, [campo]: 1e308 });
    expect(r.success).toBe(false);
    if (!r.success) {
      expect(r.error.issues.find((i) => i.path[0] === campo)?.message).toMatch(/no máximo 99\.999,999/);
    }
  });

  it("P-14: trecho linear de 0 m segue aceito (o CHECK do banco é km_final >= km_inicial)", () => {
    expect(TRECHO_CADASTRO_SCHEMA.safeParse({ ...linearBase, km_final: 42 }).success).toBe(true);
  });

  it("rejeita linear sem km_final", () => {
    const { km_final: _km_final, ...rest } = linearBase;
    const r = TRECHO_CADASTRO_SCHEMA.safeParse(rest);
    expect(r.success).toBe(false);
    if (!r.success) {
      expect(r.error.issues.some((i) => i.path[0] === "km_final")).toBe(true);
    }
  });

  it("rejeita linear sem sentido/pista/faixa", () => {
    const { sentido: _s, pista: _p, faixa: _f, ...rest } = linearBase;
    const r = TRECHO_CADASTRO_SCHEMA.safeParse(rest);
    expect(r.success).toBe(false);
    if (!r.success) {
      const paths = r.error.issues.map((i) => i.path[0]);
      expect(paths).toEqual(expect.arrayContaining(["sentido", "pista", "faixa"]));
    }
  });

  it("rejeita linear com km_final menor que km_inicial", () => {
    const r = TRECHO_CADASTRO_SCHEMA.safeParse({ ...linearBase, km_final: 40 });
    expect(r.success).toBe(false);
  });

  it("pontual com sentido/pista/faixa ausentes NÃO reprova (campos são opcionais fora do linear)", () => {
    const r = TRECHO_CADASTRO_SCHEMA.safeParse({ ...pontualBase, km_final: undefined });
    expect(r.success).toBe(true);
  });
});

describe("buildTrechoCadastroInsert", () => {
  it("nulla km_final/sentido/pista/faixa quando pontual mesmo se enviados", () => {
    const parsed = TRECHO_CADASTRO_SCHEMA.parse({
      tipo: "pontual",
      rodovia: "BR-116",
      km_inicial: 42,
      km_final: 999, // não deveria sobreviver — pontual descarta
      sentido: "crescente",
      latitude: -23.5,
      longitude: -46.6,
    });
    const payload = buildTrechoCadastroInsert(parsed, OBRA_ID);
    expect(payload.tipo).toBe("pontual");
    expect(payload.km_final).toBeNull();
    expect(payload.sentido).toBeNull();
    expect(payload.pista).toBeNull();
    expect(payload.faixa).toBeNull();
    expect(payload.geom).toEqual({ type: "Point", coordinates: [-46.6, -23.5] });
  });

  it("preserva os 4 campos lineares quando linear", () => {
    const parsed = TRECHO_CADASTRO_SCHEMA.parse({
      tipo: "linear",
      rodovia: "BR-116",
      km_inicial: 42,
      km_final: 42.5,
      sentido: "crescente",
      pista: "principal",
      faixa: "faixa_1",
      latitude: -23.5,
      longitude: -46.6,
    });
    const payload = buildTrechoCadastroInsert(parsed, OBRA_ID);
    expect(payload.km_final).toBe(42.5);
    expect(payload.sentido).toBe("crescente");
    expect(payload.pista).toBe("principal");
    expect(payload.faixa).toBe("faixa_1");
  });
});
