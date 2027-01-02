import { describe, it, expect, vi, beforeEach } from "vitest";

type QueryResult = { data: unknown; error: unknown; count?: number | null };

function makeBuilder(result: QueryResult) {
  const calls = {
    eq: [] as unknown[][],
    order: [] as unknown[][],
    range: null as unknown[] | null,
  };
  const builder = {
    eq: (...args: unknown[]) => {
      calls.eq.push(args);
      return builder;
    },
    order: (...args: unknown[]) => {
      calls.order.push(args);
      return builder;
    },
    range: (...args: unknown[]) => {
      calls.range = args;
      return builder;
    },
    then: (resolve: (v: QueryResult) => void) => resolve(result),
  };
  return { builder, calls };
}

let lastCalls: ReturnType<typeof makeBuilder>["calls"];
let queryResult: QueryResult;
let selectOptsSeen: unknown;

const rpcMock = vi.fn();
const updates: { row: unknown; col?: string; val?: unknown }[] = [];
let updateResult: { error: unknown } = { error: null };

const supabaseMock = {
  rpc: (...args: unknown[]) => rpcMock(...args),
  from: (_table: string) => ({
    select: (_cols: string, opts?: unknown) => {
      selectOptsSeen = opts;
      const { builder, calls } = makeBuilder(queryResult);
      lastCalls = calls;
      return builder;
    },
    update: (row: unknown) => {
      const u: { row: unknown; col?: string; val?: unknown } = { row };
      updates.push(u);
      return {
        eq: (col: string, val: unknown) => {
          u.col = col;
          u.val = val;
          return Promise.resolve(updateResult);
        },
      };
    },
  }),
};

vi.mock("@/lib/supabase-server", () => ({
  createServerClient: async () => supabaseMock,
}));
vi.mock("@/lib/auth", () => ({ requireUser: vi.fn() }));

import * as fs from "node:fs";
import * as path from "node:path";
import { listNfes, listFornecedores, acharFornecedoresPorCnpj, createNfe, gravarNotaArquivo } from "../queries";
import { FRASES_NOTA_PEDIDO } from "../schema";

const OBRA_ID = "obra-1";
const NFE_ROW = {
  id: "nf1",
  numero: "NF-001",
  data_nf: "2026-08-01",
  quantidade_t: 10,
  status: "valido",
  fornecedor_id: null,
  fornecedor: null,
  ligante_id: "l1",
  ligante: { nome: "CAP 50/70", codigo: "COT.LIG.001" },
  local_entrega_id: null,
  local_entrega: null,
  ensaios: null,
  observacao: null,
  criado_em: "2026-08-01T00:00:00Z",
};

beforeEach(() => {
  queryResult = { data: [NFE_ROW], error: null, count: 1 };
  selectOptsSeen = undefined;
  rpcMock.mockReset();
  updates.length = 0;
  updateResult = { error: null };
});

describe("listNfes", () => {
  it("sem page: não chama .range() (busca tudo — lib/pendencia depende disso)", async () => {
    const result = await listNfes(OBRA_ID);
    expect(lastCalls.range).toBeNull();
    expect(result.total).toBe(1);
  });

  it("com page: chama .range() com from/to corretos", async () => {
    await listNfes(OBRA_ID, { page: 1 });
    expect(lastCalls.range).toEqual([0, 49]);
  });

  it("status filtra via .eq('status', ...)", async () => {
    await listNfes(OBRA_ID, { status: "pendente" });
    expect(lastCalls.eq).toContainEqual(["status", "pendente"]);
  });

  it("sempre pede count exact", async () => {
    await listNfes(OBRA_ID);
    expect(selectOptsSeen).toEqual({ count: "exact" });
  });

  it("erro retorna {rows:[], total:0}, não lança", async () => {
    queryResult = { data: null, error: { message: "boom" }, count: null };
    const result = await listNfes(OBRA_ID, { page: 1 });
    expect(result).toEqual({ rows: [], total: 0 });
  });
});

describe("listFornecedores", () => {
  it("só traz fornecedor ativo e homologado para ligante", async () => {
    queryResult = { data: [{ id: "f1", nome: "Distribuidora Exemplo", cnpj: "11222333000181" }], error: null };
    const r = await listFornecedores();
    expect(r).toEqual([{ id: "f1", nome: "Distribuidora Exemplo", cnpj: "11222333000181" }]);
    expect(lastCalls.eq).toContainEqual(["ativo", true]);
    expect(lastCalls.eq).toContainEqual(["homologado_ligante", true]);
  });

  it("erro de leitura devolve null, não lista vazia", async () => {
    queryResult = { data: null, error: { message: "falha" } };
    expect(await listFornecedores()).toBeNull();
  });
});

describe("acharFornecedoresPorCnpj", () => {
  const f = (id: string, cnpj: string | null, extra: Record<string, unknown> = {}) => ({ id, nome: `Fornecedor ${id}`, cnpj, homologado_ligante: true, ...extra });

  it("casa o CNPJ com ou sem máscara e devolve a marca de homologação", async () => {
    queryResult = {
      data: [f("a", "11.222.333/0001-81"), f("b", "11222333000181", { homologado_ligante: false }), f("c", "99999999000199")],
      error: null,
    };
    const r = await acharFornecedoresPorCnpj("11222333000181");
    expect(r).toEqual([
      { id: "a", nome: "Fornecedor a", homologado: true },
      { id: "b", nome: "Fornecedor b", homologado: false },
    ]);
    expect(lastCalls.eq).toContainEqual(["ativo", true]);
  });

  it("aceita o CNPJ de entrada com máscara", async () => {
    queryResult = { data: [f("a", "11222333000181")], error: null };
    expect(await acharFornecedoresPorCnpj("11.222.333/0001-81")).toHaveLength(1);
  });

  it("ignora o nome: fornecedor sem CNPJ no cadastro não é achado", async () => {
    queryResult = { data: [f("a", null, { nome: "Distribuidora Exemplo de Ligantes Ltda" })], error: null };
    expect(await acharFornecedoresPorCnpj("11222333000181")).toEqual([]);
  });

  it("erro de leitura lança: 'não achei' só vale quando o banco respondeu", async () => {
    queryResult = { data: null, error: { code: "XX000", message: "falha" } };
    await expect(acharFornecedoresPorCnpj("11222333000181")).rejects.toBeTruthy();
  });
});

describe("createNfe", () => {
  const PEDIDO = "550e8400-e29b-41d4-a716-446655440000";
  const entrada = {
    numero: "NF-1",
    data_nf: "2026-07-14",
    quantidade_t: 19.2,
    pedido_id: PEDIDO,
    local_entrega_id: null,
    tanque_id: null,
    data_chegada: null,
    valor_unitario: 750.5,
    ensaios: null,
    observacao: "obs",
  };

  it("chama nota_fiscal_gravar_com_pedido com origem manual, sem itens, e o pedido", async () => {
    rpcMock.mockResolvedValue({ data: "nf-1", error: null });
    const r = await createNfe(OBRA_ID, entrada);
    expect(r).toEqual({ id: "nf-1" });
    expect(rpcMock).toHaveBeenCalledTimes(1);
    const [nome, args] = rpcMock.mock.calls[0];
    expect(nome).toBe("nota_fiscal_gravar_com_pedido");
    const p = (args as { p: { acao: string; obra_id: string; pedido_id: string; nota: Record<string, unknown>; itens: unknown[] } }).p;
    expect(p).toMatchObject({ acao: "criar", obra_id: OBRA_ID, pedido_id: PEDIDO, itens: [] });
    expect(p.nota).toMatchObject({ numero: "NF-1", data_nf: "2026-07-14", quantidade_t: 19.2, valor_unitario: 750.5, observacao: "obs", origem: "manual" });
    for (const c of ["ligante_id", "usina_id", "fornecedor_id", "tanque_id", "local_entrega_id", "data_chegada"]) expect(p.nota).not.toHaveProperty(c);
    expect(updates).toHaveLength(0);
  });

  it("manda o tanque e o local quando escolhidos", async () => {
    rpcMock.mockResolvedValue({ data: "nf-1", error: null });
    await createNfe(OBRA_ID, { ...entrada, tanque_id: "t-1", local_entrega_id: "l-1", data_chegada: "2026-07-15" });
    const p = (rpcMock.mock.calls[0][1] as { p: { nota: Record<string, unknown> } }).p;
    expect(p.nota).toMatchObject({ tanque_id: "t-1", local_entrega_id: "l-1", data_chegada: "2026-07-15" });
  });

  it("createNfe manda ensaios dentro da nota e não faz update depois", async () => {
    rpcMock.mockResolvedValue({ data: "nf-1", error: null });
    const r = await createNfe(OBRA_ID, { ...entrada, ensaios: "Laudo cap" });
    expect(r).toEqual({ id: "nf-1" });
    const p = (rpcMock.mock.calls[0][1] as { p: { nota: Record<string, unknown> } }).p;
    expect(p.nota).toMatchObject({ ensaios: "Laudo cap" });
    expect(updates).toHaveLength(0);
  });

  it("23505 vira a frase do número repetido", async () => {
    rpcMock.mockResolvedValue({ data: null, error: { code: "23505", message: "Nota repetida: a chave de acesso, ou o número com o CNPJ do emitente, já existe." } });
    expect(await createNfe(OBRA_ID, entrada)).toEqual({ error: "Já existe uma NF-e com este número nesta obra." });
  });

  it("frase do banco que está na lista passa como está; fora da lista não chega à tela", async () => {
    const encerrado = "Este pedido está encerrado. Escolha outro pedido ou fale com o gestor.";
    rpcMock.mockResolvedValue({ data: null, error: { code: "23514", message: encerrado } });
    expect(await createNfe(OBRA_ID, entrada)).toEqual({ error: encerrado });
    rpcMock.mockResolvedValue({ data: null, error: { code: "23514", message: "Frase que o banco inventou." } });
    const r = await createNfe(OBRA_ID, entrada);
    expect(r.error).toBeTruthy();
    expect(r.error).not.toContain("inventou");
  });

  it("banco sem a função: pede para avisar o suporte", async () => {
    rpcMock.mockResolvedValue({ data: null, error: { code: "PGRST202", message: "Could not find the function" } });
    expect(await createNfe(OBRA_ID, entrada)).toEqual({ error: "O banco ainda não tem a nota ligada ao pedido. Avise o suporte." });
  });
});

describe("gravarNotaArquivo", () => {
  it("chama nota_fiscal_gravar_com_pedido e devolve o id", async () => {
    rpcMock.mockResolvedValue({ data: "n-1", error: null });
    const p = { acao: "criar", obra_id: OBRA_ID, pedido_id: "p-1", nota: {}, itens: [] };
    expect(await gravarNotaArquivo(p, "criar")).toEqual({ ok: true, id: "n-1" });
    expect(rpcMock).toHaveBeenCalledWith("nota_fiscal_gravar_com_pedido", { p });
  });

  it("frase da lista passa com o SQLSTATE certo e não passa com outro", async () => {
    const frase = "O CNPJ do destinatário não está na lista de CNPJ aceitos da empresa.";
    rpcMock.mockResolvedValue({ data: null, error: { code: "23514", message: frase } });
    expect(await gravarNotaArquivo({}, "criar")).toEqual({ ok: false, error: frase });
    rpcMock.mockResolvedValue({ data: null, error: { code: "XX000", message: frase } });
    const r = await gravarNotaArquivo({}, "criar");
    expect(r.ok).toBe(false);
    expect(r.ok === false && r.error).not.toBe(frase);
  });

  it("frase fora da lista não chega à tela", async () => {
    rpcMock.mockResolvedValue({ data: null, error: { code: "23514", message: "Mensagem qualquer do banco." } });
    const r = await gravarNotaArquivo({}, "criar");
    expect(r.ok === false && r.error).not.toContain("qualquer");
  });

  it("completar: 42501 e P0002 viram a mesma frase de recusa, mesmo com frase da lista", async () => {
    const frases: string[] = [];
    for (const [code, message] of [["42501", "Sem permissão."], ["P0002", "Nota não encontrada."]]) {
      rpcMock.mockResolvedValue({ data: null, error: { code, message } });
      const r = await gravarNotaArquivo({}, "completar");
      if (r.ok) throw new Error("devia recusar");
      frases.push(r.error);
    }
    expect(frases[0]).toBe(frases[1]);
    expect(frases[0]).not.toMatch(/não encontrada|Sem permissão/i);
  });

  it("banco sem a função: pede para avisar o suporte", async () => {
    rpcMock.mockResolvedValue({ data: null, error: { code: "42883", message: "function does not exist" } });
    expect(await gravarNotaArquivo({}, "criar")).toEqual({ ok: false, error: "O banco ainda não tem a nota ligada ao pedido. Avise o suporte." });
  });
});

describe("FRASES_NOTA_PEDIDO", () => {
  it("paridade: toda frase que nota_fiscal_gravar_com_pedido e ligante_entrega_da_nota escrevem na 0275 está na lista do app, e nada além", () => {
    const sql = fs.readFileSync(path.resolve(__dirname, "../../../../db/migrations/0275_nota_fiscal_pedido_homologado.sql"), "utf8");
    const ini = sql.indexOf("create function public.ligante_entrega_da_nota");
    const fim = sql.indexOf("-- 6. Pedido só a fornecedor homologado");
    expect(ini).toBeGreaterThan(0);
    expect(fim).toBeGreaterThan(ini);
    const corpo = sql.slice(ini, fim);
    // As duas funções, e só elas: nenhuma outra função entra entre as duas marcas.
    expect([...corpo.matchAll(/create (?:or replace )?function public\.(\w+)/g)].map((m) => m[1])).toEqual(["ligante_entrega_da_nota", "nota_fiscal_gravar_com_pedido"]);
    const doBanco = new Set([...corpo.matchAll(/raise exception '((?:[^']|'')*)'\s+using errcode = '(\w+)'/g)].map((m) => m[1].replace(/''/g, "'")));
    expect(doBanco.size).toBeGreaterThan(15);
    expect([...doBanco].filter((f) => !FRASES_NOTA_PEDIDO.includes(f))).toEqual([]);
    expect(FRASES_NOTA_PEDIDO.filter((f) => !doBanco.has(f))).toEqual([]);
  });
});
