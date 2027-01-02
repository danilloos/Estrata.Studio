import { describe, it, expect, vi, beforeEach } from "vitest";

const h = vi.hoisted(() => ({
  resp: { data: { id: "f1" } as unknown, error: null as unknown },
  inserido: [] as Record<string, unknown>[],
  atualizado: [] as Record<string, unknown>[],
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/logger", () => ({ logger: { warn: vi.fn(), error: vi.fn() } }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => ({ id: "u1" }) }));
vi.mock("@/lib/tenant", () => ({ resolveTenantId: async () => "t1" }));
vi.mock("@/lib/supabase-server", () => ({
  createServerClient: async () => ({
    from: () => {
      const c: Record<string, unknown> = {};
      c.select = () => c;
      c.order = () => c;
      c.single = async () => h.resp;
      c.insert = (v: Record<string, unknown>) => {
        h.inserido.push(v);
        return c;
      };
      c.update = (v: Record<string, unknown>) => {
        h.atualizado.push(v);
        return c;
      };
      c.eq = () => c;
      c.then = (ok: (v: unknown) => unknown, ko: (e: unknown) => unknown) => Promise.resolve(h.resp).then(ok, ko);
      return c;
    },
  }),
}));

import { createFornecedor, definirHomologacaoLigante, listFornecedores, updateFornecedor } from "../queries";

const VALORES = { nome: "Fornecedor Exemplo", cnpj: "11222333000181", ativo: true } as Parameters<typeof createFornecedor>[0];

beforeEach(() => {
  h.resp = { data: { id: "f1" }, error: null };
  h.inserido.length = 0;
  h.atualizado.length = 0;
});

describe("homologação do fornecedor de ligante", () => {
  it("a listagem lê a coluna homologado_ligante", async () => {
    h.resp = { data: [{ id: "f1", homologado_ligante: true }], error: null };
    const [linha] = await listFornecedores();
    expect(linha.homologado_ligante).toBe(true);
  });

  it("definirHomologacaoLigante grava só a marca", async () => {
    h.resp = { data: null, error: null };
    expect(await definirHomologacaoLigante("f1", false)).toEqual({ ok: true });
    expect(h.atualizado).toEqual([{ homologado_ligante: false }]);
  });

  it("42501 vira a frase da homologação", async () => {
    h.resp = { data: null, error: { code: "42501", message: "Só o administrador" } };
    expect(await definirHomologacaoLigante("f1", true)).toEqual({
      ok: false,
      error: "Só o administrador da empresa muda a homologação do fornecedor de ligante.",
    });
  });

  it("criar sem a marca nos valores não manda a coluna (o banco força false)", async () => {
    await createFornecedor(VALORES);
    expect(h.inserido[0]).not.toHaveProperty("homologado_ligante");
  });

  it("criar com a marca nos valores manda a coluna", async () => {
    await createFornecedor({ ...VALORES, homologado_ligante: true });
    expect(h.inserido[0]).toMatchObject({ homologado_ligante: true });
  });

  it("editar sem a marca nos valores não manda a coluna; com a marca, manda", async () => {
    await updateFornecedor("f1", VALORES);
    expect(h.atualizado[0]).not.toHaveProperty("homologado_ligante");
    await updateFornecedor("f1", { ...VALORES, homologado_ligante: false });
    expect(h.atualizado[1]).toMatchObject({ homologado_ligante: false });
  });
});
