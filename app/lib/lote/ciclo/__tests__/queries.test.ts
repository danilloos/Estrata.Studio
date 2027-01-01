import { describe, it, expect, vi, beforeEach } from "vitest";

/** Lote aberto/fechado da usina (T-250 fatia 3): chamadas às funções do banco e leitura da lista. */

const calls: Array<[string, unknown]> = [];
let rpcResult: { data: unknown; error: unknown } = { data: null, error: null };
let tabelas: Record<string, { data: unknown; error: unknown }> = {};

vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase-server", () => ({
  createServerClient: async () => ({
    rpc: (nome: string, args: unknown) => {
      calls.push([`rpc:${nome}`, args]);
      return Promise.resolve(rpcResult);
    },
    from: (t: string) => {
      calls.push(["from", t]);
      const resultado = () => Promise.resolve(tabelas[t] ?? { data: [], error: null });
      const b: Record<string, unknown> = {
        select: () => b,
        eq: (c: string, v: unknown) => (calls.push([`eq:${t}.${c}`, v]), b),
        in: (c: string, v: unknown) => (calls.push([`in:${t}.${c}`, v]), b),
        is: (c: string, v: unknown) => (calls.push([`is:${t}.${c}`, v]), b),
        order: () => b,
        then: (res: (v: unknown) => unknown, rej: (e: unknown) => unknown) => resultado().then(res, rej),
      };
      return b;
    },
  }),
}));

import { abrirLote, fecharLote, reabrirLote, listLotesDaUsina, listDosagensDaUsina } from "../queries";

beforeEach(() => {
  calls.length = 0;
  rpcResult = { data: null, error: null };
  tabelas = {};
});

describe("abrirLote", () => {
  it("chama abrir_lote e devolve id e código", async () => {
    rpcResult = { data: [{ lote_id: "l-1", lote_codigo: "USI03-20261130-001" }], error: null };
    const r = await abrirLote({ usina_id: "u-1", dosagem_id: "d-1", data: "2026-11-30" });
    expect(calls).toContainEqual(["rpc:abrir_lote", { p_usina: "u-1", p_dosagem: "d-1", p_data: "2026-11-30" }]);
    expect(r).toEqual({ id: "l-1", codigo: "USI03-20261130-001" });
  });

  it("data omitida vai nula (o banco usa o dia de Brasília)", async () => {
    rpcResult = { data: [{ lote_id: "l-1", lote_codigo: "X" }], error: null };
    await abrirLote({ usina_id: "u-1", dosagem_id: "d-1" });
    expect(calls).toContainEqual(["rpc:abrir_lote", { p_usina: "u-1", p_dosagem: "d-1", p_data: null }]);
  });

  it("0263: receita sem aprovação (RC001) e usina sem obra ativa (OB001) têm frase própria", async () => {
    rpcResult = { data: null, error: { code: "RC001", message: "x" } };
    expect((await abrirLote({ usina_id: "u-1", dosagem_id: "d-1" })).error).toMatch(/não foi aprovado/i);
    rpcResult = { data: null, error: { code: "OB001", message: "x" } };
    expect((await abrirLote({ usina_id: "u-1", dosagem_id: "d-1" })).error).toMatch(/nenhuma obra ativa/i);
  });

  it("traduz o erro pelo SQLSTATE: 23505 = já há lote aberto do traço", async () => {
    rpcResult = { data: null, error: { code: "23505", message: "qualquer texto" } };
    const r = await abrirLote({ usina_id: "u-1", dosagem_id: "d-1" });
    expect(r.error).toMatch(/lote aberto deste traço/i);
  });

  it("23514 = usina sem código; 42501 = sem permissão", async () => {
    rpcResult = { data: null, error: { code: "23514", message: "x" } };
    expect((await abrirLote({ usina_id: "u-1", dosagem_id: "d-1" })).error).toMatch(/código/i);
    rpcResult = { data: null, error: { code: "42501", message: "x" } };
    expect((await abrirLote({ usina_id: "u-1", dosagem_id: "d-1" })).error).toMatch(/permissão/i);
  });

  it("resposta sem linha vira erro (não devolve id vazio)", async () => {
    rpcResult = { data: [], error: null };
    expect((await abrirLote({ usina_id: "u-1", dosagem_id: "d-1" })).error).toBeTruthy();
  });
});

describe("fecharLote / reabrirLote", () => {
  it("fechar chama fechar_lote", async () => {
    expect(await fecharLote("l-1")).toEqual({ ok: true });
    expect(calls).toContainEqual(["rpc:fechar_lote", { p_lote: "l-1" }]);
  });

  it("fechar: 23514 = já fechado", async () => {
    rpcResult = { data: null, error: { code: "23514", message: "x" } };
    const r = await fecharLote("l-1");
    expect(r).toMatchObject({ ok: false });
    expect(!r.ok && r.error).toMatch(/fechado/i);
  });

  it("reabrir manda a justificativa", async () => {
    expect(await reabrirLote("l-1", "Faltou lançar uma carga")).toEqual({ ok: true });
    expect(calls).toContainEqual(["rpc:reabrir_lote", { p_lote: "l-1", p_justificativa: "Faltou lançar uma carga" }]);
  });

  it("reabrir: 23505 = outro lote aberto do traço", async () => {
    rpcResult = { data: null, error: { code: "23505", message: "x" } };
    const r = await reabrirLote("l-1", "motivo");
    expect(!r.ok && r.error).toMatch(/outro lote aberto/i);
  });
});

describe("listLotesDaUsina", () => {
  it("lista só lote novo (sem obra) da usina, com traço, abertura e estado", async () => {
    tabelas.lote_usinagem = {
      data: [
        {
          id: "l-1", codigo: "USI03-20261130-001", data_usinagem: "2026-11-30",
          aberto_em: "2026-11-30T12:00:00Z", fechado_em: null, reaberto_em: null, justificativa_reabertura: null,
          dosagem: { numero: "PD-001", tipo_ligante: "CAP 50/70" },
          aberto: { nome: "Maria" },
        },
        {
          id: "l-2", codigo: "USI03-20261129-001", data_usinagem: "2026-11-29",
          aberto_em: "2026-11-29T12:00:00Z", fechado_em: "2026-11-29T20:00:00Z", reaberto_em: null, justificativa_reabertura: null,
          dosagem: [{ numero: "PD-002", tipo_ligante: "CAP 30/45" }],
          aberto: null,
        },
      ],
      error: null,
    };
    const r = await listLotesDaUsina("u-1");
    expect(calls).toContainEqual(["eq:lote_usinagem.usina_id", "u-1"]);
    expect(calls).toContainEqual(["is:lote_usinagem.obra_id", null]);
    expect(r).toHaveLength(2);
    expect(r[0]).toMatchObject({ id: "l-1", codigo: "USI03-20261130-001", traco: "PD-001 · CAP 50/70", abertoPor: "Maria", fechado: false, saidas: 0 });
    expect(r[1]).toMatchObject({ traco: "PD-002 · CAP 30/45", abertoPor: null, fechado: true });
  });

  it("erro de leitura devolve lista vazia", async () => {
    tabelas.lote_usinagem = { data: null, error: { message: "x" } };
    expect(await listLotesDaUsina("u-1")).toEqual([]);
  });
});

describe("listDosagensDaUsina", () => {
  it("traços ativos dos projetos das obras atendidas pela usina", async () => {
    tabelas.usina_obra = { data: [{ obra: { projeto_id: "p-1" } }, { obra: { projeto_id: "p-1" } }, { obra: { projeto_id: "p-2" } }], error: null };
    tabelas.projeto_dosagem = { data: [{ id: "d-1", numero: "PD-001", tipo_ligante: "CAP 50/70", teor_ligante_alvo: 5.2 }], error: null };
    const r = await listDosagensDaUsina("u-1");
    expect(calls).toContainEqual(["eq:usina_obra.usina_id", "u-1"]);
    expect(calls).toContainEqual(["in:projeto_dosagem.project_id", ["p-1", "p-2"]]);
    expect(calls).toContainEqual(["eq:projeto_dosagem.status", "aprovado"]); // 0263: só receita aprovada abre lote
    expect(r).toEqual([{ id: "d-1", nome: "PD-001 · CAP 50/70 (5,2%)", codigo: "PD-001" }]);
  });

  it("sem obra atendida ou com erro: lista vazia sem consultar dosagem", async () => {
    tabelas.usina_obra = { data: [], error: null };
    expect(await listDosagensDaUsina("u-1")).toEqual([]);
    expect(calls).not.toContainEqual(["from", "projeto_dosagem"]);
  });
});
