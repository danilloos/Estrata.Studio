import { describe, it, expect, vi, beforeEach } from "vitest";

type Result = { data: unknown; error: unknown };
interface Chamada { tabela: string; op: string; args: unknown[] }

const chamadas: Chamada[] = [];
const rpcChamadas: { nome: string; args: unknown }[] = [];
let rpcResposta: Result = { data: null, error: null };
let respostas: Record<string, Result[]> = {};

function proximo(tabela: string): Result {
  const fila = respostas[tabela] ?? [];
  return fila.length > 1 ? fila.shift()! : (fila[0] ?? { data: null, error: null });
}

function chain(tabela: string): PromiseLike<Result> & Record<string, unknown> {
  const c: Record<string, unknown> = {};
  for (const op of ["select", "insert", "update", "delete", "eq", "is", "in", "not", "order", "single", "maybeSingle"]) {
    c[op] = (...args: unknown[]) => {
      chamadas.push({ tabela, op, args });
      return c;
    };
  }
  c.then = (resolve: (v: Result) => void) => Promise.resolve(proximo(tabela)).then(resolve);
  return c as PromiseLike<Result> & Record<string, unknown>;
}

vi.mock("@/lib/supabase-server", () => ({
  createServerClient: async () => ({
    from: (t: string) => chain(t),
    rpc: async (nome: string, args: unknown) => {
      rpcChamadas.push({ nome, args });
      return rpcResposta;
    },
  }),
}));
vi.mock("@/lib/auth", () => ({ requireUser: async () => ({ id: "user-1" }) }));
vi.mock("@/lib/tenant", () => ({ resolveTenantId: async () => "tenant-1" }));

import { createUsina, definirCodigoUsina, ligarUsinaObra, listUsinasDisponiveis, updateUsina } from "../queries";
import type { UsinaFormValues } from "../schema";

const VALORES = { nome: "Usina Central", cnpj: null, ativo: true, codigo: "CEN01" } as unknown as UsinaFormValues;

beforeEach(() => {
  chamadas.length = 0;
  rpcChamadas.length = 0;
  rpcResposta = { data: null, error: null };
  respostas = {};
});

describe("createUsina (usina do cliente, atômica)", () => {
  it("chama a função criar_usina uma vez (usina + vínculo na mesma transação)", async () => {
    rpcResposta = { data: "u-1", error: null };
    const r = await createUsina("obra-1", VALORES);
    expect(r).toEqual({ id: "u-1" });
    expect(rpcChamadas).toHaveLength(1);
    expect(rpcChamadas[0].nome).toBe("criar_usina");
    expect(rpcChamadas[0].args).toMatchObject({ p_obra: "obra-1", p_nome: "Usina Central", p_codigo: "CEN01" });
    // nenhum caminho de dois INSERTs
    expect(chamadas.filter((c) => c.op === "insert")).toEqual([]);
  });

  it("código ou nome repetido no cliente: frase clara (SQLSTATE 23505)", async () => {
    rpcResposta = { data: null, error: { code: "23505", message: "x" } };
    const r = await createUsina("obra-1", VALORES);
    expect(r.error).toMatch(/nome neste cliente ou com este código/i);
  });

  it("sem permissão na obra: acesso negado (SQLSTATE 42501)", async () => {
    rpcResposta = { data: null, error: { code: "42501", message: "x" } };
    const r = await createUsina("obra-1", VALORES);
    expect(r.error).toMatch(/negado/i);
  });
});

describe("erros do banco em usina (T-250)", () => {
  it("SQLSTATE 28000 (sem sessão) vira a frase de sessão", async () => {
    rpcResposta = { data: null, error: { code: "28000", message: "Sessão inválida." } };
    const r = await createUsina("obra-1", VALORES);
    expect(r.error).toBe("Não foi possível confirmar sua sessão. Saia e entre de novo.");
  });

  it("apagar o código (SQLSTATE 23514 do trigger) vira frase sobre o código", async () => {
    respostas = {
      usina: [
        { data: { id: "u-1", nome: "x", cnpj: null, municipio: null, uf: null, ativo: true }, error: null },
        { data: null, error: { code: "23514", message: "O código da usina não pode ser apagado." } },
      ],
    };
    const r = await updateUsina("u-1", "obra-1", VALORES);
    expect(r).toEqual({ ok: false, error: expect.stringMatching(/código.*não pode (ficar vazio|ser apagado)/i) });
  });
});

describe("definirCodigoUsina", () => {
  it("atualiza só o código, e só de usina sem código (.is codigo null)", async () => {
    respostas = { usina: [{ data: [{ id: "u-1" }], error: null }] };
    expect(await definirCodigoUsina("u-1", "NOV01")).toEqual({ ok: true });
    expect(chamadas.find((c) => c.op === "update")!.args[0]).toEqual({ codigo: "NOV01" });
    const is = chamadas.filter((c) => c.op === "is").map((c) => c.args);
    expect(is).toContainEqual(["codigo", null]);
    expect(is).toContainEqual(["excluido_em", null]);
    expect(chamadas.find((c) => c.tabela === "usina" && c.op === "select")!.args[0]).toBe("id");
  });

  it("0 linhas: já tem código ou sem acesso", async () => {
    respostas = { usina: [{ data: [], error: null }] };
    expect(await definirCodigoUsina("u-1", "NOV01")).toEqual({
      ok: false,
      error: "Esta usina já tem código ou você não tem acesso.",
    });
  });

  it("código repetido (23505): frase de código repetido", async () => {
    respostas = { usina: [{ data: null, error: { code: "23505", message: "dup" } }] };
    expect(await definirCodigoUsina("u-1", "NOV01")).toEqual({
      ok: false,
      error: expect.stringMatching(/código já usado no sistema/i),
    });
  });
});

describe("updateUsina", () => {
  it("0 linhas atualizadas (RLS) vira acesso negado", async () => {
    respostas = {
      usina: [
        { data: { id: "u-1", nome: "x", cnpj: null, municipio: null, uf: null, ativo: true }, error: null },
        { data: [], error: null },
      ],
    };
    const r = await updateUsina("u-1", "obra-1", VALORES);
    expect(r).toEqual({ ok: false, error: expect.stringMatching(/negado/i) });
    expect(chamadas.some((c) => c.op === "update")).toBe(true);
    const sel = chamadas.filter((c) => c.tabela === "usina" && c.op === "select").pop()!;
    expect(sel.args[0]).toBe("id");
  });

  it("1 linha atualizada: ok", async () => {
    respostas = {
      usina: [
        { data: { id: "u-1", nome: "x", cnpj: null, municipio: null, uf: null, ativo: true }, error: null },
        { data: [{ id: "u-1" }], error: null },
      ],
    };
    expect(await updateUsina("u-1", "obra-1", VALORES)).toEqual({ ok: true });
  });
});

describe("ligarUsinaObra", () => {
  it("insere o vínculo", async () => {
    respostas = { usina_obra: [{ data: null, error: null }] };
    expect(await ligarUsinaObra("u-2", "obra-1")).toEqual({ ok: true });
    const lig = chamadas.find((c) => c.op === "insert")!;
    expect(lig.args[0]).toMatchObject({ tenant_id: "tenant-1", usina_id: "u-2", obra_id: "obra-1" });
  });

  it("já ligada: frase clara (SQLSTATE 23505)", async () => {
    respostas = { usina_obra: [{ data: null, error: { code: "23505", message: "dup" } }] };
    const r = await ligarUsinaObra("u-2", "obra-1");
    expect(r).toEqual({ ok: false, error: expect.stringMatching(/já está ligada/i) });
  });

  it("sem permissão: frase de acesso negado (SQLSTATE 42501)", async () => {
    respostas = { usina_obra: [{ data: null, error: { code: "42501", message: "rls" } }] };
    const r = await ligarUsinaObra("u-2", "obra-1");
    expect(r).toEqual({ ok: false, error: expect.stringMatching(/negado/i) });
  });
});

describe("listUsinasDisponiveis", () => {
  it("lista as usinas do cliente que ainda não atendem a obra", async () => {
    respostas = {
      usina_obra: [{ data: [{ usina_id: "u-1" }], error: null }],
      usina: [{ data: [{ id: "u-2", nome: "Outra", cnpj: null, codigo: "OUT01" }], error: null }],
    };
    const r = await listUsinasDisponiveis("obra-1");
    expect(r).toEqual([{ id: "u-2", nome: "Outra", cnpj: null, codigo: "OUT01" }]);
    const nao = chamadas.find((c) => c.tabela === "usina" && c.op === "not")!;
    expect(nao.args).toEqual(["id", "in", "(u-1)"]);
  });

  it("sem vínculo nenhum: não filtra", async () => {
    respostas = {
      usina_obra: [{ data: [], error: null }],
      usina: [{ data: [], error: null }],
    };
    await listUsinasDisponiveis("obra-1");
    expect(chamadas.some((c) => c.op === "not")).toBe(false);
  });
});
