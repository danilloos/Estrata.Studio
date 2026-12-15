/**
 * Consulta do histórico de decisões da ficha (0182). Cliente do banco mockado:
 * a RLS decide o que volta; aqui se confere a montagem (ordem, nomes, rótulo neutro, data de início).
 */
import { describe, it, expect, vi, beforeEach } from "vitest";

type Res = { data: unknown; error: unknown };
let decisoes: Res;
let usuarios: Res;
let desde: Res;
const orderCalls: [string, unknown][] = [];
const eqCalls: [string, unknown][] = [];

function thenable(res: Res) {
  const c: Record<string, unknown> = {
    eq: (col: string, v: unknown) => { eqCalls.push([col, v]); return c; },
    in: () => c,
    order: (col: string, o: unknown) => { orderCalls.push([col, o]); return c; },
    select: () => c,
    then: (ok: (r: Res) => unknown) => Promise.resolve(res).then(ok),
  };
  return c;
}

const supabaseMock = {
  from: (t: string) => thenable(t === "ficha_decisao" ? decisoes : usuarios),
  rpc: (name: string) => Promise.resolve(name === "ficha_decisao_desde" ? desde : { data: null, error: null }),
};

vi.mock("@/lib/supabase-server", () => ({ createServerClient: async () => supabaseMock }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => ({ id: "u" }), resolveUserContext: async () => ({}) }));
vi.mock("@/lib/nfe/queries", () => ({ updateNfeStatus: async () => ({ ok: true }) }));
vi.mock("@/lib/lote/escopo", () => ({ filtroLotesDaObra: async () => "" }));

import { listDecisoesByFichaId } from "../queries";

const FICHA = "00000000-0000-0000-0000-0000000d3c01";
const U1 = "00000000-0000-0000-0000-0000000a0f03";
const U2 = "00000000-0000-0000-0000-0000000a0f09";

beforeEach(() => {
  orderCalls.length = 0;
  eqCalls.length = 0;
  desde = { data: "2031-01-05T12:00:00Z", error: null };
  usuarios = { data: [{ id: U1, nome: "Gestor Fictício" }], error: null };
  decisoes = {
    data: [
      { id: "1", de_status: "em_ensaio", para_status: "reprovado", justificativa: "amostra fora da faixa", feito_por: U1, origem: "usuario", feito_em: "2031-01-06T10:00:00Z" },
      { id: "2", de_status: "reprovado", para_status: "repetido", justificativa: null, feito_por: U2, origem: "usuario", feito_em: "2031-01-07T10:00:00Z" },
      { id: "3", de_status: "repetido", para_status: "em_ensaio", justificativa: null, feito_por: null, origem: "sistema", feito_em: "2031-01-08T10:00:00Z" },
    ],
    error: null,
  };
});

describe("listDecisoesByFichaId", () => {
  it("lê só a ficha pedida, em ordem cronológica", async () => {
    await listDecisoesByFichaId(FICHA);
    expect(eqCalls).toContainEqual(["ficha_id", FICHA]);
    expect(orderCalls[0]).toEqual(["feito_em", { ascending: true }]);
  });

  it("resolve o nome de quem a RLS deixa ver; os demais ficam sem nome", async () => {
    const r = await listDecisoesByFichaId(FICHA);
    expect(r.decisoes.map((d) => d.feito_por_nome)).toEqual(["Gestor Fictício", null, null]);
  });

  it("devolve o início do registro", async () => {
    const r = await listDecisoesByFichaId(FICHA);
    expect(r.desde).toBe("2031-01-05T12:00:00Z");
  });

  it("erro de leitura devolve lista vazia, sem lançar", async () => {
    decisoes = { data: null, error: { code: "XX000", message: "falha" } };
    const r = await listDecisoesByFichaId(FICHA);
    expect(r.decisoes).toEqual([]);
  });

  it("falha ao ler os nomes só deixa os nomes nulos", async () => {
    usuarios = { data: null, error: { code: "XX000", message: "falha" } };
    const r = await listDecisoesByFichaId(FICHA);
    expect(r.decisoes).toHaveLength(3);
    expect(r.decisoes.every((d) => d.feito_por_nome === null)).toBe(true);
  });

  it("sem data de início conhecida, desde é nulo", async () => {
    desde = { data: null, error: { code: "42883", message: "não existe" } };
    const r = await listDecisoesByFichaId(FICHA);
    expect(r.desde).toBeNull();
  });
});
