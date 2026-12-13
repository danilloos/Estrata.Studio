import { describe, it, expect, vi, beforeEach } from "vitest";

type Chamada = { tabela: string; op: string; args: unknown[]; filtros: [string, unknown][] };
const m = vi.hoisted(() => ({
  chamadas: [] as Chamada[],
  respostas: [] as { data?: unknown; error?: unknown; count?: number }[],
  sql: [] as { text: string; values: unknown[]; tx: boolean }[],
  sqlRespostas: [] as unknown[][],
  sqlFalha: false,
}));

function builder(tabela: string) {
  const c: Chamada = { tabela, op: "select", args: [], filtros: [] };
  m.chamadas.push(c);
  const b: Record<string, unknown> = {};
  for (const op of ["select", "insert", "update"]) {
    b[op] = (...args: unknown[]) => {
      if (op === "select" && c.op !== "select") return b;
      c.op = op;
      c.args = args;
      return b;
    };
  }
  for (const f of ["eq", "is", "in", "order", "limit"]) {
    b[f] = (...a: unknown[]) => (c.filtros.push([f, a]), b);
  }
  b.maybeSingle = () => Promise.resolve(m.respostas.shift() ?? { data: null, error: null });
  b.then = (ok: (v: unknown) => unknown, ko: (e: unknown) => unknown) =>
    Promise.resolve(m.respostas.shift() ?? { data: [], error: null }).then(ok, ko);
  return b;
}

vi.mock("@/lib/supabase-server", () => ({ createServerClient: () => Promise.resolve({ from: builder }) }));
vi.mock("@/lib/logger", () => ({ logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() } }));

function fakeSql(tx: boolean) {
  return (strings: TemplateStringsArray, ...values: unknown[]) => {
    m.sql.push({ text: strings.join("$").replace(/\s+/g, " ").trim(), values, tx });
    return Promise.resolve(m.sqlRespostas.shift() ?? []);
  };
}
vi.mock("@/lib/supabase-admin", () => ({
  adminSql: () => ({
    begin: async (cb: (tx: unknown) => Promise<unknown>) => {
      if (m.sqlFalha) throw new Error("boom");
      return cb(fakeSql(true));
    },
  }),
}));

import {
  arquivarUnidade,
  conferirConjunto,
  criarUnidade,
  reordenarUnidades,
  restaurarCatalogoPadrao,
} from "../unidades_admin";
import { UNIDADES_PADRAO } from "@/lib/domain/sondagem/unidades";

const P = "33333333-3333-3333-3333-333333333333";
const T = "11111111-1111-1111-1111-111111111111";
const U = (n: number) => `00000000-0000-0000-0000-00000000000${n}`;

beforeEach(() => {
  m.chamadas.length = 0;
  m.respostas.length = 0;
  m.sql.length = 0;
  m.sqlRespostas.length = 0;
  m.sqlFalha = false;
});

describe("conferirConjunto", () => {
  it("aceita o conjunto exato, em qualquer ordem", () => {
    expect(conferirConjunto([U(2), U(1)], [U(1), U(2)])).toBeNull();
  });
  it("recusa faltando, estranho e duplicado", () => {
    expect(conferirConjunto([U(1)], [U(1), U(2)])).toMatch(/não cobre/);
    expect(conferirConjunto([U(1), U(3)], [U(1), U(2)])).toMatch(/não é desta concessão/);
    expect(conferirConjunto([U(1), U(1)], [U(1), U(2)])).toMatch(/repetidas/);
  });
});

describe("reordenarUnidades", () => {
  it("trava as ativas, confere o conjunto e grava ordem = índice + 1 numa transação", async () => {
    m.sqlRespostas.push([{ id: U(1) }, { id: U(2) }, { id: U(3) }]);
    const r = await reordenarUnidades(P, [U(3), U(1), U(2)]);
    expect(r).toEqual({ ok: true });
    expect(m.sql.every((q) => q.tx)).toBe(true);
    expect(m.sql[0].text).toMatch(/for update/);
    const updates = m.sql.slice(1);
    expect(updates.map((q) => [q.values[0], q.values[1]])).toEqual([
      [1, U(3)],
      [2, U(1)],
      [3, U(2)],
    ]);
  });

  it.each([
    ["faltando", [U(1)]],
    ["id de outra concessão", [U(1), U(2), U(9)]],
    ["duplicado", [U(1), U(1), U(2)]],
  ])("recusa %s sem gravar nada", async (_n, ids) => {
    m.sqlRespostas.push([{ id: U(1) }, { id: U(2) }, { id: U(3) }]);
    const r = await reordenarUnidades(P, ids);
    expect(r.ok).toBe(false);
    expect(m.sql).toHaveLength(1);
  });

  it("falha da transação vira erro sem exceção", async () => {
    m.sqlFalha = true;
    const r = await reordenarUnidades(P, [U(1)]);
    expect(r).toEqual({ ok: false, error: expect.stringMatching(/Nada foi alterado/) });
  });
});

describe("arquivarUnidade", () => {
  it("bloqueia com a contagem enquanto há camadas e não escreve", async () => {
    m.respostas.push({ count: 3, error: null });
    const r = await arquivarUnidade(P, U(1));
    expect(r.ok).toBe(false);
    expect((r as { error: string }).error).toMatch(/3 camadas/);
    expect(m.chamadas.some((c) => c.op === "update")).toBe(false);
  });
  it("arquiva (soft-delete) sem camadas", async () => {
    m.respostas.push({ count: 0, error: null }, { data: [{ id: U(1) }], error: null });
    const r = await arquivarUnidade(P, U(1));
    expect(r).toEqual({ ok: true });
    const up = m.chamadas.find((c) => c.op === "update")!;
    expect(Object.keys(up.args[0] as object)).toEqual(["excluido_em"]);
  });
  it("falha ao contar não arquiva", async () => {
    m.respostas.push({ count: undefined, error: { message: "x" } });
    expect((await arquivarUnidade(P, U(1))).ok).toBe(false);
    expect(m.chamadas.some((c) => c.op === "update")).toBe(false);
  });
});

describe("criarUnidade", () => {
  it("põe a unidade ao fim da ordem", async () => {
    m.respostas.push({ data: [{ ordem: 11 }], error: null }, { error: null });
    const r = await criarUnidade(T, P, { codigo: "x", nome: "X", grupo: "rocha", cor_hex: "#000000", hachura: null });
    expect(r).toEqual({ ok: true });
    const ins = m.chamadas.find((c) => c.op === "insert")!;
    expect(ins.args[0]).toMatchObject({ ordem: 12, tenant_id: T, projeto_id: P, codigo: "x" });
  });
  it("código repetido (23505) vira mensagem clara", async () => {
    m.respostas.push({ data: [], error: null }, { error: { code: "23505", message: "dup" } });
    const r = await criarUnidade(T, P, { codigo: "x", nome: "X", grupo: "rocha", cor_hex: "#000000", hachura: null });
    expect((r as { error: string }).error).toMatch(/Já existe/);
  });
});

describe("restaurarCatalogoPadrao", () => {
  it("insere só as faltantes, sem tocar nas existentes, e reativa as arquivadas", async () => {
    const existentes = [
      { id: U(1), codigo: "base", ordem: 1, excluido_em: null },
      { id: U(2), codigo: "aterro", ordem: 2, excluido_em: "2026-01-01" },
      { id: U(3), codigo: "custom", ordem: 3, excluido_em: null },
    ];
    m.respostas.push({ data: existentes, error: null }, { error: null }, { error: null });
    const r = await restaurarCatalogoPadrao(T, P);
    expect(r).toEqual({ ok: true, adicionadas: UNIDADES_PADRAO.length - 2, reativadas: ["Aterro"] });
    const ins = m.chamadas.find((c) => c.op === "insert")!;
    const novas = ins.args[0] as { codigo: string; ordem: number }[];
    expect(novas.map((n) => n.codigo)).not.toContain("base");
    expect(novas.map((n) => n.codigo)).not.toContain("aterro");
    expect(novas[0].ordem).toBe(4);
    const ups = m.chamadas.filter((c) => c.op === "update");
    expect(ups).toHaveLength(1); // uma instrução para todas as reativadas
    expect(ups[0].args[0]).toMatchObject({ excluido_em: null });
    expect(ups[0].filtros).toContainEqual(["in", ["codigo", ["aterro"]]]);
    expect(m.chamadas.filter((c) => c.op === "insert")).toHaveLength(1); // um insert multilinha
  });

  it("falha do insert não reativa nada; falha da reativação diz como concluir", async () => {
    const existentes = [{ id: U(2), codigo: "aterro", ordem: 2, excluido_em: "2026-01-01" }];
    m.respostas.push({ data: existentes, error: null }, { error: { message: "x" } });
    const r1 = await restaurarCatalogoPadrao(T, P);
    expect(r1.ok).toBe(false);
    expect(m.chamadas.filter((c) => c.op === "update")).toHaveLength(0);
    m.chamadas.length = 0;
    m.respostas.length = 0;
    m.respostas.push({ data: existentes, error: null }, { error: null }, { error: { message: "y" } });
    const r2 = await restaurarCatalogoPadrao(T, P);
    expect(!r2.ok && r2.error).toMatch(/de novo/);
  });
});
