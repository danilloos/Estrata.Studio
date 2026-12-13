import { describe, it, expect } from "vitest";
import { computeAmostragemPendente } from "../amostragem_pct";
import type { PlanoControleRow } from "@/lib/plano_controle/schema";
import type { NfeListRow } from "@/lib/nfe/schema";
import type { LoteListRow } from "@/lib/lote/schema";
import type { EnsaioListRow } from "@/lib/ensaio/schema";

function buildPlano(overrides: Partial<PlanoControleRow> = {}): PlanoControleRow {
  return {
    id: "pct-1",
    obra_id: null,
    fe_code: "FE17",
    quantidade_fixa: null,
    frequencia_valor: null,
    frequencia_unidade: null,
    contrato_ref: null,
    ...overrides,
  };
}

function buildNfe(overrides: Partial<NfeListRow> = {}): NfeListRow {
  return {
    id: "nfe-1",
    numero: "000.001",
    data_nf: "2026-08-01",
    quantidade_t: 10,
    status: "valido",
    fornecedor_id: null,
    fornecedor_nome: null,
    ligante_id: "lig-1",
    ligante_nome: "CAP 50/70",
    ligante_codigo: "CAP-50/70",
    local_entrega_id: null,
    local_entrega_nome: null,
    ensaios: null,
    observacao: null,
    criado_em: "2026-08-01T10:00:00Z",
    ...overrides,
  };
}

function buildLote(overrides: Partial<LoteListRow> = {}): LoteListRow {
  return {
    id: "lote-1",
    ticket: "LT-0001",
    data_usinagem: "2026-08-01",
    quantidade_usinada_t: 50,
    status: "liberado",
    dosagem_id: "dos-1",
    dosagem_numero: "PD-001",
    tipo_ligante: "CBUQ IV",
    teor_ligante_alvo: 5,
    teor_ligante_aferido: 5,
    teor_rap_aferido: null,
    nfe_id: null,
    nfe_numero: null,
    pilha_id: null,
    pilha_nome: null,
    observacao: null,
    criado_em: "2026-08-01T10:00:00Z",
    ...overrides,
  };
}

function buildEnsaio(overrides: Partial<EnsaioListRow> = {}): EnsaioListRow {
  return {
    id: "ensaio-1",
    data: "2026-07-01T00:00:00Z",
    familia: "ligantes",
    etapa: "laboratorio",
    ref_tipo: "ficha",
    ref_id: null,
    ref_label: null,
    tipo: "caracterizacao_cap_50_70",
    norma: null,
    resultado_valor: null,
    resultado_unidade: null,
    parecer: "aprovado",
    responsavel: null,
    laboratorio: null,
    criado_em: "2026-07-01T00:00:00Z",
    ...overrides,
  };
}

describe("computeAmostragemPendente", () => {
  it("fe_code sem regra de catálogo conhecida — não gera pendência", () => {
    const planos = [buildPlano({ fe_code: "FE999", frequencia_valor: 1, frequencia_unidade: "t" })];
    expect(computeAmostragemPendente(planos, [buildNfe()], [], [])).toEqual([]);
  });

  it("quantidade_fixa: NF-e de ligante conta por ocorrência (não por volume)", () => {
    const planos = [buildPlano({ fe_code: "FE17", quantidade_fixa: 2 })];
    const nfes = [buildNfe({ id: "n1" }), buildNfe({ id: "n2" })];
    const rows = computeAmostragemPendente(planos, nfes, [], []);
    expect(rows).toHaveLength(1);
    expect(rows[0].origem_tipo).toBe("amostragem");
    expect(rows[0].titulo).toBe("FE17");
  });

  it("quantidade_fixa: não dispara antes de atingir o threshold", () => {
    const planos = [buildPlano({ fe_code: "FE17", quantidade_fixa: 3 })];
    const nfes = [buildNfe({ id: "n1" }), buildNfe({ id: "n2" })];
    expect(computeAmostragemPendente(planos, nfes, [], [])).toEqual([]);
  });

  it("quantidade_fixa: lote (família não-ligante) conta por ocorrência", () => {
    const planos = [buildPlano({ fe_code: "FE02", quantidade_fixa: 1 })];
    const lotes = [buildLote({ tipo_ligante: "Solo arenoso" })];
    const rows = computeAmostragemPendente(planos, [], lotes, []);
    expect(rows).toHaveLength(1);
  });

  it("frequencia_valor em toneladas: soma quantidade_t de NF-e de ligante", () => {
    const planos = [buildPlano({ fe_code: "FE17", frequencia_valor: 15, frequencia_unidade: "t" })];
    const nfes = [buildNfe({ id: "n1", quantidade_t: 10 }), buildNfe({ id: "n2", quantidade_t: 10 })];
    const rows = computeAmostragemPendente(planos, nfes, [], []);
    expect(rows).toHaveLength(1);
    expect(rows[0].motivo).toContain("20.00 t acumuladas");
  });

  it("frequencia_valor em toneladas: não dispara abaixo do threshold", () => {
    const planos = [buildPlano({ fe_code: "FE17", frequencia_valor: 15, frequencia_unidade: "t" })];
    const nfes = [buildNfe({ id: "n1", quantidade_t: 10 })];
    expect(computeAmostragemPendente(planos, nfes, [], [])).toEqual([]);
  });

  it("frequencia_valor em m2/m3/dia: skip conservador (sem fonte de dado)", () => {
    const planosM2 = [buildPlano({ fe_code: "FE17", frequencia_valor: 1, frequencia_unidade: "m2" })];
    const planosDia = [buildPlano({ fe_code: "FE17", frequencia_valor: 1, frequencia_unidade: "dia" })];
    const nfes = [buildNfe({ quantidade_t: 999 })];
    expect(computeAmostragemPendente(planosM2, nfes, [], [])).toEqual([]);
    expect(computeAmostragemPendente(planosDia, nfes, [], [])).toEqual([]);
  });

  it("soma só NF-e criadas APÓS o último ensaio do tipo exigido", () => {
    const planos = [buildPlano({ fe_code: "FE17", frequencia_valor: 10, frequencia_unidade: "t" })];
    const nfes = [
      buildNfe({ id: "antigo", quantidade_t: 100, criado_em: "2026-07-01T00:00:00Z" }), // antes do ensaio — não conta
      buildNfe({ id: "novo", quantidade_t: 5, criado_em: "2026-08-05T00:00:00Z" }), // depois — conta, mas < 10
    ];
    const ensaios = [buildEnsaio({ data: "2026-08-01T00:00:00Z" })];
    expect(computeAmostragemPendente(planos, nfes, [], ensaios)).toEqual([]);
  });

  it("sem ensaio registrado ainda — conta tudo desde sempre", () => {
    const planos = [buildPlano({ fe_code: "FE17", frequencia_valor: 10, frequencia_unidade: "t" })];
    const nfes = [buildNfe({ quantidade_t: 100, criado_em: "2020-01-01T00:00:00Z" })];
    const rows = computeAmostragemPendente(planos, nfes, [], []);
    expect(rows).toHaveLength(1);
  });

  it("lote rascunho é excluído da contagem", () => {
    const planos = [buildPlano({ fe_code: "FE02", quantidade_fixa: 1 })];
    const lotes = [buildLote({ tipo_ligante: "Solo arenoso", status: "rascunho" })];
    expect(computeAmostragemPendente(planos, [], lotes, [])).toEqual([]);
  });

  it("família não bate (heurística de tipo_ligante/ligante_nome) — não conta", () => {
    const planos = [buildPlano({ fe_code: "FE17", quantidade_fixa: 1 })];
    const nfes = [buildNfe({ ligante_nome: "Brita graduada" })]; // não é família ligantes
    expect(computeAmostragemPendente(planos, nfes, [], [])).toEqual([]);
  });

  it("id é estável por (fe_code, obra_id) — mesma entrada gera mesmo id", () => {
    const planos = [buildPlano({ fe_code: "FE17", obra_id: "obra-x", quantidade_fixa: 1 })];
    const nfes = [buildNfe()];
    const rows1 = computeAmostragemPendente(planos, nfes, [], []);
    const rows2 = computeAmostragemPendente(planos, nfes, [], []);
    expect(rows1[0].id).toBe(rows2[0].id);
    expect(rows1[0].id).toBe("pct__FE17__obra-x");
  });

  it("obra_id null vira 'default' no id", () => {
    const planos = [buildPlano({ fe_code: "FE17", obra_id: null, quantidade_fixa: 1 })];
    const rows = computeAmostragemPendente(planos, [buildNfe()], [], []);
    expect(rows[0].id).toBe("pct__FE17__default");
  });

  it("criado_em é a data da entidade mais recente que completou o acumulado (não Date.now())", () => {
    const planos = [buildPlano({ fe_code: "FE17", quantidade_fixa: 2 })];
    const nfes = [
      buildNfe({ id: "n1", criado_em: "2026-08-01T00:00:00Z" }),
      buildNfe({ id: "n2", criado_em: "2026-08-10T00:00:00Z" }),
    ];
    const rows = computeAmostragemPendente(planos, nfes, [], []);
    expect(rows[0].criado_em).toBe("2026-08-10T00:00:00Z");
  });

  it("badge_status é 'atencao' (preventivo, mesma convenção da amarração)", () => {
    const planos = [buildPlano({ fe_code: "FE17", quantidade_fixa: 1 })];
    const rows = computeAmostragemPendente(planos, [buildNfe()], [], []);
    expect(rows[0].badge_status).toBe("atencao");
  });

  it("href aponta para /ensaios (sem entidade única pra deep-link — é agregado)", () => {
    const planos = [buildPlano({ fe_code: "FE17", quantidade_fixa: 1 })];
    const rows = computeAmostragemPendente(planos, [buildNfe()], [], []);
    expect(rows[0].href).toBe("/ensaios");
  });

  it("múltiplas regras PCT geram múltiplas pendências independentes", () => {
    const planos = [
      buildPlano({ fe_code: "FE17", quantidade_fixa: 1 }),
      buildPlano({ fe_code: "FE02", quantidade_fixa: 1 }),
    ];
    const nfes = [buildNfe()];
    const lotes = [buildLote({ tipo_ligante: "Solo arenoso" })];
    const rows = computeAmostragemPendente(planos, nfes, lotes, []);
    expect(rows).toHaveLength(2);
    expect(rows.map((r) => r.titulo).sort()).toEqual(["FE02", "FE17"]);
  });
});
