import { describe, it, expect } from "vitest";
import {
  APLICACAO_FORM_SCHEMA,
  APLICACAO_STATUS_ABERTA,
  MENSAGENS_PERIODO_APLICACAO,
  buildAplicacaoInsert,
  periodosCandidatos,
  resolverPeriodoAplicacao,
  rotuloPeriodo,
  type PeriodoOpcao,
} from "../aplicacao/schema";

/** T-272 F8: o período de medição da aplicação (escolha, candidatos do mês e recusa antes de gravar). */

const P1 = "11111111-1111-1111-1111-111111111111";
const P2 = "22222222-2222-2222-2222-222222222222";
const P3 = "33333333-3333-3333-3333-333333333333";

function periodo(id: string, mes: string, status: PeriodoOpcao["status"], numero = 1): PeriodoOpcao {
  return { id, mes_referencia: mes, numero, status };
}

const baseForm = {
  rodovia: "BR-116",
  km_inicial: 100,
  km_final: 100.5,
  sentido: "crescente",
  pista: "principal",
  faixa: "faixa_a",
  latitude: -23.5,
  longitude: -46.6,
  data_aplicacao: "2026-11-10",
  motivo_aplicacao: "manutencao_corretiva",
  espessura_mm: 50,
  area_m2: 1000,
  quantidade_t: 25,
};

describe("APLICACAO_FORM_SCHEMA — periodo_medicao_id", () => {
  it("aceita ausente e vazio (vira indefinido)", () => {
    expect(APLICACAO_FORM_SCHEMA.safeParse(baseForm).success).toBe(true);
    const r = APLICACAO_FORM_SCHEMA.safeParse({ ...baseForm, periodo_medicao_id: "" });
    expect(r.success).toBe(true);
    if (r.success) expect(r.data.periodo_medicao_id).toBeUndefined();
  });
  it("aceita uuid e recusa texto solto", () => {
    const ok = APLICACAO_FORM_SCHEMA.safeParse({ ...baseForm, periodo_medicao_id: P1 });
    expect(ok.success).toBe(true);
    const ruim = APLICACAO_FORM_SCHEMA.safeParse({ ...baseForm, periodo_medicao_id: "abc" });
    expect(ruim.success).toBe(false);
  });
});

describe("buildAplicacaoInsert — periodo_medicao_id", () => {
  it("leva o período escolhido", () => {
    const v = APLICACAO_FORM_SCHEMA.parse({ ...baseForm, periodo_medicao_id: P1 });
    expect(buildAplicacaoInsert(v, "t", "o").periodo_medicao_id).toBe(P1);
  });
  it("sem escolha vai nulo", () => {
    const v = APLICACAO_FORM_SCHEMA.parse(baseForm);
    expect(buildAplicacaoInsert(v, "t", "o").periodo_medicao_id).toBeNull();
  });
});

describe("APLICACAO_STATUS_ABERTA", () => {
  it("lista rascunho e em_execucao (mesma definição de 'aplicação aberta' do SQL)", () => {
    expect([...APLICACAO_STATUS_ABERTA]).toEqual(["rascunho", "em_execucao"]);
  });
});

describe("periodosCandidatos", () => {
  const todos = [
    periodo(P1, "2026-11-01", "aberto", 1),
    periodo(P2, "2026-11-01", "fechado", 2),
    periodo(P3, "2026-12-01", "aberto", 1),
  ];
  it("0 candidatos quando o mês não tem período", () => {
    expect(periodosCandidatos(todos, "2026-10-15")).toEqual([]);
  });
  it("1 candidato", () => {
    expect(periodosCandidatos(todos, "2026-12-03").map((p) => p.id)).toEqual([P3]);
  });
  it("2 candidatos, inclusive fechado", () => {
    expect(periodosCandidatos(todos, "2026-11-30").map((p) => p.id)).toEqual([P1, P2]);
  });
  it("cancelado fica fora", () => {
    const l = [periodo(P1, "2026-11-01", "cancelado"), periodo(P2, "2026-11-01", "aberto", 2)];
    expect(periodosCandidatos(l, "2026-11-10").map((p) => p.id)).toEqual([P2]);
  });
  it("o mês vem da string da data, e mes_referencia em dia diferente de 1 ainda casa", () => {
    const l = [periodo(P1, "2026-11-15", "aberto")];
    expect(periodosCandidatos(l, "2026-11-01").map((p) => p.id)).toEqual([P1]);
    expect(periodosCandidatos(l, "2026-11-30").map((p) => p.id)).toEqual([P1]);
  });
});

describe("rotuloPeriodo", () => {
  it("mostra mês/ano, número e situação", () => {
    expect(rotuloPeriodo(periodo(P1, "2026-11-01", "aberto", 2))).toBe("11/2026 · nº 2 · Aberto");
    expect(rotuloPeriodo(periodo(P1, "2026-03-01", "fechado", 1))).toBe("03/2026 · nº 1 · Fechado");
  });
});

describe("resolverPeriodoAplicacao — recusa antes de criar o trecho", () => {
  it("sem período no mês: segue sem período (aplicação não fica travada)", () => {
    expect(resolverPeriodoAplicacao([], "2026-11-10", undefined)).toEqual({ periodoId: null });
  });
  it("único período aberto: segue (o banco liga sozinho)", () => {
    expect(resolverPeriodoAplicacao([periodo(P1, "2026-11-01", "aberto")], "2026-11-10", undefined)).toEqual({
      periodoId: null,
    });
  });
  it("único período não aberto: recusa com a frase de período fechado", () => {
    for (const s of ["em_fechamento", "fechado"] as const) {
      expect(resolverPeriodoAplicacao([periodo(P1, "2026-11-01", s)], "2026-11-10", undefined)).toEqual({
        erro: MENSAGENS_PERIODO_APLICACAO.periodo_nao_aberto,
      });
    }
  });
  it("2 ou mais e nada escolhido: pede para escolher", () => {
    const l = [periodo(P1, "2026-11-01", "aberto"), periodo(P2, "2026-11-01", "aberto", 2)];
    expect(resolverPeriodoAplicacao(l, "2026-11-10", undefined)).toEqual({
      erro: MENSAGENS_PERIODO_APLICACAO.periodo_a_escolher,
    });
  });
  it("2 ou mais e escolha de período aberto: usa a escolha", () => {
    const l = [periodo(P1, "2026-11-01", "aberto"), periodo(P2, "2026-11-01", "aberto", 2)];
    expect(resolverPeriodoAplicacao(l, "2026-11-10", P2)).toEqual({ periodoId: P2 });
  });
  it("escolha de período não aberto: recusa", () => {
    const l = [periodo(P1, "2026-11-01", "aberto"), periodo(P2, "2026-11-01", "fechado", 2)];
    expect(resolverPeriodoAplicacao(l, "2026-11-10", P2)).toEqual({
      erro: MENSAGENS_PERIODO_APLICACAO.periodo_nao_aberto,
    });
  });
  it("escolha que não é do mês: pede para escolher de novo", () => {
    const l = [periodo(P1, "2026-11-01", "aberto"), periodo(P2, "2026-11-01", "aberto", 2)];
    expect(resolverPeriodoAplicacao(l, "2026-11-10", P3)).toEqual({
      erro: MENSAGENS_PERIODO_APLICACAO.periodo_a_escolher,
    });
  });
});
