import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * T-272 F8: `createAplicacao` resolve o período do mês ANTES de criar o trecho,
 * grava o período escolhido e traduz PM001/PM002/PM003 por classe.
 */

type Res = { data: unknown; error: unknown };
const h = vi.hoisted(() => ({
  results: {} as Record<string, { data: unknown; error: unknown }>,
  inserts: [] as { table: string; payload: Record<string, unknown> }[],
}));

function chain(table: string): Record<string, unknown> {
  const r = (): Res => h.results[table] ?? { data: null, error: null };
  const c: Record<string, unknown> = {};
  for (const m of ["select", "eq", "neq", "gte", "lt", "lte", "in", "is", "order", "limit"]) {
    c[m] = () => c;
  }
  c.single = () => Promise.resolve(r());
  c.maybeSingle = () => Promise.resolve(r());
  c.insert = (payload: Record<string, unknown>) => {
    h.inserts.push({ table, payload });
    return c;
  };
  Object.defineProperty(c, "data", { get: () => r().data });
  Object.defineProperty(c, "error", { get: () => r().error });
  return c;
}

// 0199: a gravação passa pela função do banco (`rpc`); o pacote enviado entra em `inserts` como { table: "rpc" }.
vi.mock("@/lib/supabase-server", () => ({
  createServerClient: async () => ({
    from: (t: string) => chain(t),
    rpc: (_fn: string, { p_payload }: { p_payload: Record<string, unknown> }) => {
      h.inserts.push({ table: "rpc", payload: p_payload });
      return Promise.resolve({ data: { inserted: true }, error: h.results.aplicacao_cbuq?.error ?? null });
    },
  }),
}));
vi.mock("@/lib/auth", () => ({ requireUser: async () => ({ id: "u1" }) }));

import { createAplicacao } from "../aplicacao/queries";
import { MENSAGENS_PERIODO_APLICACAO } from "../aplicacao/schema";

const OBRA = "00000000-0000-0000-0000-000000000001";
const P1 = "11111111-1111-1111-1111-111111111111";
const P2 = "22222222-2222-2222-2222-222222222222";

const trecho = {
  obra_id: OBRA,
  rodovia: "BR-116",
  km_inicial: 1,
  km_final: 2,
  sentido: "crescente" as const,
  pista: "principal" as const,
  faixa: "faixa_1" as const,
  latitude: -23,
  longitude: -46,
  geom: { type: "Point" as const, coordinates: [-46, -23] as [number, number] },
};

function aplicacao(extra: Record<string, unknown> = {}) {
  return {
    trecho_id: "",
    lote_id: null,
    usina_id: null,
    data_aplicacao: "2026-11-10",
    motivo_aplicacao: "manutencao_corretiva" as const,
    espessura_mm: 50,
    area_m2: 1000,
    quantidade_t: 25,
    temperatura_c: null,
    observacao: null,
    obra_id: OBRA,
    ...extra,
  };
}

// Aplicação do pacote enviado à função do banco ("" = sem período: o banco liga ao único aberto do mês).
const aplicacaoGravada = () => (h.inserts[0].payload as { aplicacao: Record<string, unknown> }).aplicacao;

function periodoRow(id: string, status: string, numero = 1) {
  return { id, mes_referencia: "2026-11-01", numero, status };
}

beforeEach(() => {
  h.inserts.length = 0;
  h.results = {
    app_user: { data: { tenant_id: "t1" }, error: null },
    trecho: { data: { id: "tr1" }, error: null },
    aplicacao_cbuq: { data: { id: "ap1" }, error: null },
  };
});

describe("createAplicacao — período de medição", () => {
  it("único período aberto: grava com período nulo (o banco liga) e cria o trecho", async () => {
    h.results.periodo_medicao = { data: [periodoRow(P1, "aberto")], error: null };
    const r = await createAplicacao(OBRA, trecho, aplicacao());
    expect(r.id).toBeTruthy();
    expect(h.inserts.map((i) => i.table)).toEqual(["rpc"]);
    expect(aplicacaoGravada().periodo_medicao_id).toBe("");
  });

  it("recusa ANTES de criar o trecho quando o único período não está aberto", async () => {
    h.results.periodo_medicao = { data: [periodoRow(P1, "fechado")], error: null };
    const r = await createAplicacao(OBRA, trecho, aplicacao());
    expect(r.error).toBe(MENSAGENS_PERIODO_APLICACAO.periodo_nao_aberto);
    expect(r.id).toBeUndefined();
    expect(h.inserts).toEqual([]);
  });

  it("recusa ANTES de criar o trecho com 2 períodos e nenhum escolhido", async () => {
    h.results.periodo_medicao = {
      data: [periodoRow(P1, "aberto"), periodoRow(P2, "aberto", 2)],
      error: null,
    };
    const r = await createAplicacao(OBRA, trecho, aplicacao());
    expect(r.error).toBe(MENSAGENS_PERIODO_APLICACAO.periodo_a_escolher);
    expect(h.inserts).toEqual([]);
  });

  it("grava o período escolhido", async () => {
    h.results.periodo_medicao = {
      data: [periodoRow(P1, "aberto"), periodoRow(P2, "aberto", 2)],
      error: null,
    };
    const r = await createAplicacao(OBRA, trecho, aplicacao({ periodo_medicao_id: P2 }));
    expect(r.id).toBeTruthy();
    expect(aplicacaoGravada().periodo_medicao_id).toBe(P2);
  });

  it("sem período no mês: segue e grava nulo", async () => {
    h.results.periodo_medicao = { data: [], error: null };
    const r = await createAplicacao(OBRA, trecho, aplicacao());
    expect(r.id).toBeTruthy();
    expect(aplicacaoGravada().periodo_medicao_id).toBe("");
  });

  it.each([
    ["PM001", MENSAGENS_PERIODO_APLICACAO.periodo_nao_aberto],
    ["PM002", MENSAGENS_PERIODO_APLICACAO.periodo_com_aplicacao_aberta],
    ["PM003", MENSAGENS_PERIODO_APLICACAO.periodo_a_escolher],
  ])("o banco recusa com %s: devolve a frase da classe", async (code, frase) => {
    h.results.periodo_medicao = { data: [], error: null };
    h.results.aplicacao_cbuq = { data: null, error: { code, message: "qualquer" } };
    const r = await createAplicacao(OBRA, trecho, aplicacao());
    expect(r.error).toBe(frase);
  });
});
