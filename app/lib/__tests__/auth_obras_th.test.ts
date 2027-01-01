import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * T-281 G: `listAccessibleObras` traz também lote/TH/obra principal/tipo para o seletor rápido
 * da topbar. O app pode subir antes da migration 0166: erro na leitura nova -> relê com as colunas
 * antigas (mesmo padrão de `carregarObrasParaEscolha`).
 */
vi.mock("@/lib/logger", () => ({ logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn() } }));
vi.mock("next/headers", () => ({ cookies: () => ({ get: () => undefined, set: () => {}, delete: () => {} }) }));
vi.mock("next/navigation", () => ({ redirect: vi.fn() }));

const h = vi.hoisted(() => ({
  selects: [] as string[],
  respostas: [] as { data: unknown; error: unknown }[],
  membershipErro: null as unknown,
}));

vi.mock("@/lib/supabase-server", () => ({
  createServerClient: async () => ({
    auth: { getUser: async () => ({ data: { user: { id: "u1" } } }) },
    rpc: async () => ({ data: false, error: null }),
    from: (tabela: string) => ({
      select: (colunas: string) => {
        const b: Record<string, unknown> = {};
        const resultado = () => {
          if (tabela === "projeto_membership") {
            return h.membershipErro
              ? { data: null, error: h.membershipErro }
              : { data: [{ projeto_id: "p1", role: "gestor" }], error: null };
          }
          h.selects.push(colunas);
          return h.respostas.shift() ?? { data: [], error: null };
        };
        b.eq = () => b;
        b.in = () => b;
        b.is = () => b;
        b.then = (ok: (v: unknown) => unknown) => Promise.resolve(resultado()).then(ok);
        return b;
      },
    }),
  }),
}));

import { listAccessibleObras } from "../auth";

const LINHA_NOVA = {
  id: "o1",
  nome: "Obra 1",
  codigo: "O1",
  projeto_id: "p1",
  status: "encerrado",
  projeto: { nome: "Concessão", codigo: "C" },
  trecho_homogeneo_id: "th1",
  obra_principal_id: null,
  tipo_catalogo: "recuperacao",
  trecho_homogeneo: { codigo: "TH20", lote_concessao_id: "l1" },
};

beforeEach(() => {
  h.selects.length = 0;
  h.respostas.length = 0;
  h.membershipErro = null;
});

describe("listAccessibleObras — campos da hierarquia (T-281 G)", () => {
  it("lê as colunas novas e mapeia TH, lote, principal e tipo", async () => {
    h.respostas.push({ data: [LINHA_NOVA], error: null });
    const r = await listAccessibleObras();
    expect(h.selects).toHaveLength(1);
    expect(h.selects[0]).toContain("trecho_homogeneo_id");
    expect(h.selects[0]).toContain("obra_principal_id");
    expect(h.selects[0]).toContain("tipo_catalogo");
    expect(h.selects[0]).toContain("status");
    expect(r?.[0].situacao).toBe("encerrado");
    expect(h.selects[0]).toContain("trecho_homogeneo(codigo, lote_concessao_id)");
    expect(r?.[0]).toMatchObject({
      id: "o1",
      trecho_homogeneo_id: "th1",
      trecho_homogeneo_codigo: "TH20",
      trecho_homogeneo_lote_id: "l1",
      obra_principal_id: null,
      tipo_catalogo: "recuperacao",
    });
  });

  it("aceita o embed do TH como array e acesso com principal", async () => {
    h.respostas.push({
      data: [{ ...LINHA_NOVA, id: "a1", obra_principal_id: "o1", tipo_catalogo: "acessos", trecho_homogeneo: [{ codigo: "TH20", lote_concessao_id: null }] }],
      error: null,
    });
    const r = await listAccessibleObras();
    expect(r?.[0]).toMatchObject({ obra_principal_id: "o1", tipo_catalogo: "acessos", trecho_homogeneo_codigo: "TH20", trecho_homogeneo_lote_id: null });
  });

  it("obra sem TH: campos nulos", async () => {
    h.respostas.push({ data: [{ ...LINHA_NOVA, trecho_homogeneo_id: null, trecho_homogeneo: null }], error: null });
    const r = await listAccessibleObras();
    expect(r?.[0]).toMatchObject({ trecho_homogeneo_id: null, trecho_homogeneo_codigo: null, trecho_homogeneo_lote_id: null });
  });

  it("migration pendente: erro na leitura nova -> relê só com as colunas antigas, sem campos novos", async () => {
    h.respostas.push({ data: null, error: { code: "42703", message: "column obra.trecho_homogeneo_id does not exist" } });
    h.respostas.push({ data: [{ id: "o1", nome: "Obra 1", codigo: "O1", projeto_id: "p1", projeto: { nome: "Concessão", codigo: "C" } }], error: null });
    const r = await listAccessibleObras();
    expect(h.selects).toHaveLength(2);
    expect(h.selects[1]).toBe("id, nome, codigo, projeto_id, projeto(nome, codigo)");
    expect(r).toEqual([
      { id: "o1", nome: "Obra 1", codigo: "O1", role: "gestor", projeto_id: "p1", projeto_nome: "Concessão", projeto_codigo: "C" },
    ]);
  });

  it("erro também na releitura: lança (nunca devolve lista vazia, que a tela leria como 'sem obras')", async () => {
    h.respostas.push({ data: null, error: { code: "XX000", message: "boom" } });
    h.respostas.push({ data: null, error: { code: "XX000", message: "boom" } });
    await expect(listAccessibleObras()).rejects.toThrow();
  });

  it("erro na leitura das memberships: lança em vez de lista vazia", async () => {
    h.membershipErro = { code: "XX000", message: "boom" };
    await expect(listAccessibleObras()).rejects.toThrow();
  });
});

describe("listAccessibleObras — estado da localização (T-282)", () => {
  it("lê localizacao_estado junto das colunas da hierarquia e expõe no resumo", async () => {
    h.respostas.push({ data: [{ ...LINHA_NOVA, id: "a1", tipo_catalogo: "acessos", localizacao_estado: "provisoria" }], error: null });
    const r = await listAccessibleObras();
    expect(h.selects).toHaveLength(1);
    expect(h.selects[0]).toContain("localizacao_estado");
    expect(r?.[0]).toMatchObject({ localizacao_estado: "provisoria" });
  });

  it("obra que não é acesso: estado nulo; valor desconhecido vira nulo", async () => {
    h.respostas.push({
      data: [{ ...LINHA_NOVA, localizacao_estado: null }, { ...LINHA_NOVA, id: "o2", localizacao_estado: "outro" }],
      error: null,
    });
    const r = await listAccessibleObras();
    expect(r?.map((o) => o.localizacao_estado)).toEqual([null, null]);
  });

  it("coluna nova ausente (migration 0171 pendente): relê SÓ sem ela, mantendo a hierarquia", async () => {
    h.respostas.push({ data: null, error: { code: "42703", message: "column obra.localizacao_estado does not exist" } });
    h.respostas.push({ data: [LINHA_NOVA], error: null });
    const r = await listAccessibleObras();
    expect(h.selects).toHaveLength(2);
    expect(h.selects[1]).not.toContain("localizacao_estado");
    expect(h.selects[1]).toContain("trecho_homogeneo_id");
    expect(r?.[0]).toMatchObject({ trecho_homogeneo_codigo: "TH20" });
    expect(r?.[0]).not.toHaveProperty("localizacao_estado");
  });

  it("falha sem citar a coluna nova segue direto para as colunas antigas", async () => {
    h.respostas.push({ data: null, error: { code: "XX000", message: "boom" } });
    h.respostas.push({ data: [], error: null });
    await listAccessibleObras();
    expect(h.selects[1]).toBe("id, nome, codigo, projeto_id, projeto(nome, codigo)");
  });
});

