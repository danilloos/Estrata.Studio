import { describe, it, expect, vi, beforeEach } from "vitest";

const h = vi.hoisted(() => ({
  resp: { data: null as unknown, error: null as unknown },
  inserido: [] as unknown[],
  apagado: [] as string[],
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/logger", () => ({ logger: { warn: vi.fn(), error: vi.fn() } }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => ({ id: "u1" }) }));
vi.mock("@/lib/tenant", () => ({ resolveTenantId: async () => "t1" }));
vi.mock("@/lib/supabase-server", () => ({
  createServerClient: async () => ({
    from: (tabela: string) => {
      expect(tabela).toBe("tenant_cnpj_aceito");
      const c: Record<string, unknown> = {};
      c.select = () => c;
      c.order = () => c;
      c.insert = (v: unknown) => {
        h.inserido.push(v);
        return Promise.resolve(h.resp);
      };
      c.delete = () => ({
        eq: (_col: string, id: string) => {
          h.apagado.push(id);
          return Promise.resolve(h.resp);
        },
      });
      c.then = (ok: (v: unknown) => unknown, ko: (e: unknown) => unknown) => Promise.resolve(h.resp).then(ok, ko);
      return c;
    },
  }),
}));

import { incluirCnpjAceito, listarCnpjAceitos, removerCnpjAceito } from "../queries";

beforeEach(() => {
  h.resp = { data: null, error: null };
  h.inserido.length = 0;
  h.apagado.length = 0;
});

describe("listarCnpjAceitos", () => {
  it("devolve as linhas", async () => {
    const linha = { id: "a", cnpj: "11444777000161", razao_social: "Empresa Exemplo Ltda", criado_em: "2027-01-01T00:00:00Z" };
    h.resp = { data: [linha], error: null };
    expect(await listarCnpjAceitos()).toEqual([linha]);
  });

  it("lista vazia de verdade volta []", async () => {
    h.resp = { data: [], error: null };
    expect(await listarCnpjAceitos()).toEqual([]);
  });

  it("falha de leitura volta null, nunca lista vazia", async () => {
    h.resp = { data: null, error: { code: "XX000", message: "falhou" } };
    expect(await listarCnpjAceitos()).toBeNull();
  });
});

describe("incluirCnpjAceito", () => {
  it("grava com o cliente resolvido no servidor", async () => {
    expect(await incluirCnpjAceito({ cnpj: "11444777000161", razao_social: "Empresa Exemplo Ltda" })).toEqual({ ok: true });
    expect(h.inserido[0]).toMatchObject({ tenant_id: "t1", cnpj: "11444777000161", razao_social: "Empresa Exemplo Ltda", criado_por: "u1" });
  });

  it("23505 vira 'Este CNPJ já está na lista.'", async () => {
    h.resp = { data: null, error: { code: "23505", message: "duplicate key" } };
    expect(await incluirCnpjAceito({ cnpj: "11444777000161", razao_social: "X" })).toEqual({ ok: false, error: "Este CNPJ já está na lista." });
  });

  it("42501 vira a frase do administrador", async () => {
    h.resp = { data: null, error: { code: "42501", message: "rls" } };
    expect(await incluirCnpjAceito({ cnpj: "11444777000161", razao_social: "X" })).toEqual({
      ok: false,
      error: "Só o administrador da empresa muda a lista de CNPJ aceitos.",
    });
  });
});

describe("removerCnpjAceito", () => {
  it("apaga pelo id", async () => {
    expect(await removerCnpjAceito("abc")).toEqual({ ok: true });
    expect(h.apagado).toEqual(["abc"]);
  });

  it("42501 vira a frase do administrador", async () => {
    h.resp = { data: null, error: { code: "42501", message: "rls" } };
    expect(await removerCnpjAceito("abc")).toEqual({ ok: false, error: "Só o administrador da empresa muda a lista de CNPJ aceitos." });
  });
});
