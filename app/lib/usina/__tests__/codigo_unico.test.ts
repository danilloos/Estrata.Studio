import { describe, it, expect, vi, beforeEach } from "vitest";

/** Código da usina único no sistema (T-250 fatia 3b, migration 0137): sugestão ao repetir. */

type R = { data: unknown; error: unknown };
const rpcs: Array<[string, unknown]> = [];
let respostas: Record<string, R> = {};
let updateResult: R = { data: [{ id: "u-1" }], error: null };

vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase-server", () => ({
  createServerClient: async () => ({
    rpc: async (nome: string, args: unknown) => {
      rpcs.push([nome, args]);
      return respostas[nome] ?? { data: null, error: null };
    },
    from: () => {
      const c: Record<string, unknown> = {};
      for (const op of ["update", "eq", "is", "select"]) c[op] = () => c;
      c.maybeSingle = () => Promise.resolve({ data: { id: "u-1", nome: "U", codigo: null }, error: null });
      c.then = (res: (v: R) => unknown) => Promise.resolve(updateResult).then(res);
      return c;
    },
  }),
}));
vi.mock("@/lib/auth", () => ({ requireUser: async () => ({ id: "user-1" }) }));
vi.mock("@/lib/tenant", () => ({ resolveTenantId: async () => "tenant-1" }));

import { codigoUsinaLivre, createUsina, definirCodigoUsina, updateUsina } from "../queries";

const VALORES = { nome: "Usina X", codigo: "USX", cnpj: null, ativo: true } as never;

beforeEach(() => {
  rpcs.length = 0;
  respostas = {};
  updateResult = { data: [{ id: "u-1" }], error: null };
});

describe("codigoUsinaLivre", () => {
  it("pede ao banco o código livre a partir da base", async () => {
    respostas.sugerir_codigo_usina = { data: "USX2", error: null };
    expect(await codigoUsinaLivre("usx")).toBe("USX2");
    expect(rpcs).toContainEqual(["sugerir_codigo_usina", { p_base: "usx" }]);
  });

  it("erro ou base curta: null", async () => {
    respostas.sugerir_codigo_usina = { data: null, error: { message: "x" } };
    expect(await codigoUsinaLivre("usx")).toBeNull();
    respostas.sugerir_codigo_usina = { data: null, error: null };
    expect(await codigoUsinaLivre("ab")).toBeNull();
  });
});

describe("definirCodigoUsina com código já usado", () => {
  it("23505: 'Código já usado no sistema; sugestão: XXXX'", async () => {
    updateResult = { data: null, error: { code: "23505", message: "dup" } };
    respostas.sugerir_codigo_usina = { data: "USX2", error: null };
    const r = await definirCodigoUsina("u-1", "USX");
    expect(r).toEqual({ ok: false, error: "Código já usado no sistema; sugestão: USX2" });
    expect(rpcs).toContainEqual(["sugerir_codigo_usina", { p_base: "USX" }]);
  });

  it("sem sugestão disponível: só 'Código já usado no sistema.'", async () => {
    updateResult = { data: null, error: { code: "23505", message: "dup" } };
    const r = await definirCodigoUsina("u-1", "USX");
    expect(r).toEqual({ ok: false, error: "Código já usado no sistema." });
  });
});

describe("updateUsina com código já usado (T-250.3c)", () => {
  it("23505 com o código ocupado: mostra a sugestão", async () => {
    updateResult = { data: null, error: { code: "23505", message: "dup" } };
    respostas.codigo_usina_disponivel = { data: false, error: null };
    respostas.sugerir_codigo_usina = { data: "USX2", error: null };
    const r = await updateUsina("u-1", "obra-1", VALORES);
    expect(r).toEqual({ ok: false, error: "Código já usado no sistema; sugestão: USX2" });
  });

  it("23505 com o código livre (nome repetido): mantém a frase do nome", async () => {
    updateResult = { data: null, error: { code: "23505", message: "dup" } };
    respostas.codigo_usina_disponivel = { data: true, error: null };
    const r = await updateUsina("u-1", "obra-1", VALORES);
    expect(!r.ok && r.error).toMatch(/nome neste cliente ou com este código/i);
  });
});

describe("createUsina com código já usado", () => {
  it("23505 com o código ocupado: mostra a sugestão", async () => {
    respostas.criar_usina = { data: null, error: { code: "23505", message: "dup" } };
    respostas.codigo_usina_disponivel = { data: false, error: null };
    respostas.sugerir_codigo_usina = { data: "USX2", error: null };
    const r = await createUsina("obra-1", VALORES);
    expect(r.error).toBe("Código já usado no sistema; sugestão: USX2");
  });

  it("23505 com o código livre (nome repetido): mantém a frase do nome", async () => {
    respostas.criar_usina = { data: null, error: { code: "23505", message: "dup" } };
    respostas.codigo_usina_disponivel = { data: true, error: null };
    const r = await createUsina("obra-1", VALORES);
    expect(r.error).toMatch(/nome/i);
    expect(r.error).not.toMatch(/sugestão/i);
  });
});
