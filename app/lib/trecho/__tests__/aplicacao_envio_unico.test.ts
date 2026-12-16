import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * 0199 (DECISÃO-231): o cadastro online de aplicação usa o mesmo caminho do offline (`fn_sync_aplicacao_cbuq`) e carrega o
 * identificador do envio, gerado no aparelho. Dois envios do mesmo identificador devolvem a MESMA aplicação, sem erro.
 */
type RpcRes = { data: unknown; error: unknown };
const h = vi.hoisted(() => ({
  rpcCalls: [] as { fn: string; args: { p_payload: Record<string, any> } }[],
  rpcResults: [] as { data: unknown; error: unknown }[],
  periodos: [] as unknown[],
}));

function chain(table: string): Record<string, unknown> {
  const c: Record<string, unknown> = {};
  for (const m of ["select", "eq", "neq", "gte", "lt", "lte", "in", "is", "order", "limit"]) c[m] = () => c;
  const r = (): RpcRes =>
    table === "periodo_medicao" ? { data: h.periodos, error: null } : { data: null, error: null };
  c.single = () => Promise.resolve(r());
  c.maybeSingle = () => Promise.resolve(r());
  Object.defineProperty(c, "data", { get: () => r().data });
  Object.defineProperty(c, "error", { get: () => r().error });
  return c;
}

vi.mock("@/lib/supabase-server", () => ({
  createServerClient: async () => ({
    from: (t: string) => chain(t),
    rpc: (fn: string, args: { p_payload: Record<string, any> }) => {
      h.rpcCalls.push({ fn, args });
      return Promise.resolve(h.rpcResults.shift() ?? { data: { inserted: true }, error: null });
    },
  }),
}));
vi.mock("@/lib/auth", () => ({ requireUser: async () => ({ id: "u1" }) }));

import { createAplicacao } from "../aplicacao/queries";
import { MENSAGENS_PERIODO_APLICACAO } from "../aplicacao/schema";

const OBRA = "00000000-0000-0000-0000-000000000001";
const ENVIO = "9b1f6c1e-3c2a-4d57-8a77-2f0c6f5a1e11";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

const trecho = {
  obra_id: OBRA,
  rodovia: "BR-116",
  km_inicial: 1,
  km_final: 2,
  sentido: "crescente" as const,
  pista: "principal" as const,
  faixa: "faixa_a" as const,
  latitude: -23,
  longitude: -46,
  geom: { type: "Point" as const, coordinates: [-46, -23] as [number, number] },
};
const aplicacao = {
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
};

beforeEach(() => {
  h.rpcCalls.length = 0;
  h.rpcResults.length = 0;
  h.periodos = [];
});

describe("createAplicacao — envio único", () => {
  it("grava pela função do banco com o identificador do envio como id da aplicação", async () => {
    h.rpcResults.push({ data: { inserted: true, aplicacaoId: ENVIO }, error: null });
    const r = await createAplicacao(OBRA, trecho, aplicacao, ENVIO);
    expect(r).toEqual({ id: ENVIO });
    expect(h.rpcCalls).toHaveLength(1);
    expect(h.rpcCalls[0].fn).toBe("fn_sync_aplicacao_cbuq");
    const p = h.rpcCalls[0].args.p_payload;
    expect(p.obra_id).toBe(OBRA);
    expect(p.aplicacao.id).toBe(ENVIO);
    expect(p.trecho.id).toMatch(UUID);
    expect(p.trecho.rodovia).toBe("BR-116");
    expect(p.trecho.latitude).toBe(-23);
  });

  it("o segundo envio do mesmo identificador devolve a mesma aplicação, sem erro", async () => {
    h.rpcResults.push({ data: { inserted: true, aplicacaoId: ENVIO }, error: null });
    h.rpcResults.push({ data: { inserted: false, aplicacaoId: ENVIO }, error: null });
    const a = await createAplicacao(OBRA, trecho, aplicacao, ENVIO);
    const b = await createAplicacao(OBRA, trecho, aplicacao, ENVIO);
    expect(b).toEqual(a);
    expect(b.error).toBeUndefined();
  });

  it("corrida entre dois envios (23505 no primeiro): tenta de novo uma vez e devolve a aplicação do vencedor", async () => {
    h.rpcResults.push({ data: null, error: { code: "23505", message: "conflito de identificador" } });
    h.rpcResults.push({ data: { inserted: false, aplicacaoId: ENVIO }, error: null });
    const r = await createAplicacao(OBRA, trecho, aplicacao, ENVIO);
    expect(r).toEqual({ id: ENVIO });
    expect(h.rpcCalls).toHaveLength(2);
  });

  it("23505 que persiste (identificador de outra obra): frase clara, sem a palavra erro técnico", async () => {
    h.rpcResults.push({ data: null, error: { code: "23505", message: "x" } });
    h.rpcResults.push({ data: null, error: { code: "23505", message: "x" } });
    const r = await createAplicacao(OBRA, trecho, aplicacao, ENVIO);
    expect(r.id).toBeUndefined();
    expect(r.error).toMatch(/envio/i);
    expect(r.error).not.toMatch(/23505|duplicate|violates/i);
  });

  it("sem identificador (tela antiga): o servidor gera um e grava uma vez", async () => {
    const r = await createAplicacao(OBRA, trecho, aplicacao);
    expect(r.id).toMatch(UUID);
    expect(h.rpcCalls[0].args.p_payload.aplicacao.id).toBe(r.id);
  });

  it("período escolhido vai no pacote; a recusa por período continua ANTES de gravar", async () => {
    h.periodos = [{ id: "p1", mes_referencia: "2026-11-01", numero: 1, status: "fechado" }];
    const r = await createAplicacao(OBRA, trecho, aplicacao, ENVIO);
    expect(r.error).toBe(MENSAGENS_PERIODO_APLICACAO.periodo_nao_aberto);
    expect(h.rpcCalls).toEqual([]);
  });

  it("PM003 do banco vira a frase da classe", async () => {
    h.rpcResults.push({ data: null, error: { code: "PM003", message: "qualquer" } });
    const r = await createAplicacao(OBRA, trecho, aplicacao, ENVIO);
    expect(r.error).toBe(MENSAGENS_PERIODO_APLICACAO.periodo_a_escolher);
  });
});
