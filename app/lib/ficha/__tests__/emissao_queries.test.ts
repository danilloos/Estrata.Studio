/**
 * Consultas da emissão da ficha antes da validação (0228). Cliente do banco mockado: a RLS e a função do banco
 * decidem; aqui se confere a chamada, a ordem, o nome do autor e o comportamento em erro.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";

type Res = { data: unknown; error: unknown };
let emissoes: Res;
let usuarios: Res;
let rpcRes: Res;
const orderCalls: [string, unknown][] = [];
const eqCalls: [string, unknown][] = [];
const rpcCalls: [string, unknown][] = [];
const tabelas: string[] = [];

function thenable(res: Res) {
  const c: Record<string, unknown> = {
    eq: (col: string, v: unknown) => { eqCalls.push([col, v]); return c; },
    in: () => c,
    order: (col: string, o: unknown) => { orderCalls.push([col, o]); return c; },
    select: () => c,
    maybeSingle: () => Promise.resolve(res),
    then: (ok: (r: Res) => unknown) => Promise.resolve(res).then(ok),
  };
  return c;
}

const supabaseMock = {
  from: (t: string) => { tabelas.push(t); return thenable(t === "ficha_emissao" ? emissoes : usuarios); },
  rpc: (name: string, args: unknown) => { rpcCalls.push([name, args]); return Promise.resolve(rpcRes); },
};

vi.mock("@/lib/supabase-server", () => ({ createServerClient: async () => supabaseMock }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => ({ id: "u" }), resolveUserContext: async () => ({}) }));
vi.mock("@/lib/nfe/queries", () => ({ updateNfeStatus: async () => ({ ok: true }) }));
vi.mock("@/lib/lote/escopo", () => ({ filtroLotesDaObra: async () => "" }));

import { listEmissoesByFichaId, nomeDoUsuario, registrarEmissaoFicha } from "../queries";

const FICHA = "00000000-0000-0000-0000-000000228f01";
const U1 = "00000000-0000-0000-0000-0000000a0f03";
const U2 = "00000000-0000-0000-0000-0000000a0f09";

beforeEach(() => {
  orderCalls.length = 0;
  eqCalls.length = 0;
  rpcCalls.length = 0;
  tabelas.length = 0;
  rpcRes = { data: "id-emissao", error: null };
  usuarios = { data: [{ id: U1, nome: "Operador Fictício" }], error: null };
  emissoes = {
    data: [
      { id: "1", ficha_status: "em_ensaio", ficha_versao: 2, emitido_por: U1, emitido_em: "2031-01-06T10:00:00Z" },
      { id: "2", ficha_status: "reprovado", ficha_versao: 3, emitido_por: U2, emitido_em: "2031-01-07T10:00:00Z" },
    ],
    error: null,
  };
});

describe("registrarEmissaoFicha", () => {
  it("chama a função do banco com a ficha, e só com ela (autor e cliente vêm da sessão)", async () => {
    expect(await registrarEmissaoFicha(FICHA)).toBe(true);
    expect(rpcCalls).toEqual([["registrar_emissao_ficha", { p_ficha: FICHA }]]);
  });

  it("erro do banco devolve falso, sem lançar", async () => {
    rpcRes = { data: null, error: { code: "42501", message: "negado" } };
    expect(await registrarEmissaoFicha(FICHA)).toBe(false);
  });

  it("resposta sem id também é falha (nada foi gravado)", async () => {
    rpcRes = { data: null, error: null };
    expect(await registrarEmissaoFicha(FICHA)).toBe(false);
  });
});

describe("listEmissoesByFichaId", () => {
  it("lê só a ficha pedida, em ordem cronológica", async () => {
    await listEmissoesByFichaId(FICHA);
    expect(tabelas[0]).toBe("ficha_emissao");
    expect(eqCalls).toContainEqual(["ficha_id", FICHA]);
    expect(orderCalls[0]).toEqual(["emitido_em", { ascending: true }]);
  });

  it("resolve o nome de quem a RLS deixa ver; os demais ficam sem nome", async () => {
    const r = await listEmissoesByFichaId(FICHA);
    expect(r.map((e) => e.emitido_por_nome)).toEqual(["Operador Fictício", null]);
    expect(r[0]).toMatchObject({ id: "1", ficha_status: "em_ensaio", ficha_versao: 2, emitido_em: "2031-01-06T10:00:00Z" });
  });

  it("erro de leitura devolve lista vazia, sem lançar", async () => {
    emissoes = { data: null, error: { code: "XX000", message: "falha" } };
    expect(await listEmissoesByFichaId(FICHA)).toEqual([]);
  });

  it("falha ao ler os nomes só deixa os nomes nulos", async () => {
    usuarios = { data: null, error: { code: "XX000", message: "falha" } };
    const r = await listEmissoesByFichaId(FICHA);
    expect(r.map((e) => e.emitido_por_nome)).toEqual([null, null]);
  });
});

describe("nomeDoUsuario", () => {
  it("devolve o nome do usuário da sessão", async () => {
    usuarios = { data: { nome: "Operador Fictício" }, error: null };
    expect(await nomeDoUsuario(U1)).toBe("Operador Fictício");
    expect(eqCalls).toContainEqual(["id", U1]);
  });

  it("sem linha, sem nome ou com erro: nulo", async () => {
    usuarios = { data: null, error: null };
    expect(await nomeDoUsuario(U1)).toBeNull();
    usuarios = { data: { nome: "" }, error: null };
    expect(await nomeDoUsuario(U1)).toBeNull();
    usuarios = { data: null, error: { message: "x" } };
    expect(await nomeDoUsuario(U1)).toBeNull();
  });
});
