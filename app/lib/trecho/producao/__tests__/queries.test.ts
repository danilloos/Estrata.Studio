import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * Migration 0271: `valor_unitario` some do SELECT de quem não é admin/gestor. A tabela nunca é lida com a coluna nem com `*`;
 * o valor vem da view `vw_producao_valor`, só quando a tela já sabe que a pessoa pode ver. Escrita: inserção sem valor,
 * depois a RPC `producao_definir_valor`.
 */
const h = vi.hoisted(() => ({
  selects: [] as { tabela: string; cols: string }[],
  inserts: [] as { tabela: string; payload: Record<string, unknown> }[],
  rpc: vi.fn(),
  rpcResult: { error: null as null | { code?: string; message?: string } },
  views: { data: [] as unknown[], error: null as null | { message: string } },
  producaoRows: [] as unknown[],
}));

function chain(tabela: string, resolve: () => unknown) {
  const c: Record<string, unknown> = {};
  for (const m of ["eq", "is", "in", "order", "limit"]) c[m] = () => c;
  c.maybeSingle = () => Promise.resolve({ data: { id: "per1", status: "aberto" }, error: null });
  c.single = () => Promise.resolve({ data: { id: `${tabela}-novo` }, error: null });
  c.then = (res: (v: unknown) => unknown) => res(resolve());
  return c;
}

vi.mock("@/lib/supabase-server", () => ({
  createServerClient: async () => ({
    from: (tabela: string) => ({
      select: (cols: string) => {
        h.selects.push({ tabela, cols });
        if (tabela === "vw_producao_valor") return chain(tabela, () => h.views);
        return chain(tabela, () => ({ data: h.producaoRows, error: null }));
      },
      insert: (payload: Record<string, unknown>) => {
        h.inserts.push({ tabela, payload });
        return { select: () => chain(tabela, () => ({ data: null, error: null })) };
      },
    }),
    rpc: (...a: unknown[]) => {
      h.rpc(...a);
      return Promise.resolve(h.rpcResult);
    },
  }),
}));
vi.mock("@/lib/auth", () => ({ requireUser: async () => ({ id: "u1" }) }));
vi.mock("@/lib/tenant", () => ({ resolveTenantId: async () => "t1" }));
vi.mock("server-only", () => ({}));
vi.mock("../../_shared", async (orig) => {
  const real = await orig<typeof import("../../_shared")>();
  return {
    ...real,
    fetchTrechoMap: async () =>
      new Map([
        [
          "tr1",
          {
            id: "tr1",
            rodovia: "TESTE-001",
            km_inicial: 1,
            km_final: 2,
            sentido: "crescente",
            pista: "principal",
            faixa: "1",
            latitude: 0,
            longitude: 0,
          },
        ],
      ]),
  };
});

import { createProducaoEtapa, definirValorProducao, listProducaoByPeriodo } from "../queries";
import type { ProducaoEtapaInsertPayload } from "../schema";

const linha = {
  id: "pe1",
  periodo_medicao_id: "per1",
  trecho_id: "tr1",
  empreiteira_id: "e1",
  etapa_servico: "capa_asfaltica",
  etapa_outro_descricao: null,
  quantidade: 10,
  unidade: "m2",
  criado_em: "2027-01-01T00:00:00Z",
  empreiteira: { id: "e1", nome: "TESTE Empreiteira" },
};

const trechoPayload = {
  rodovia: "TESTE-001",
  km_inicial: 1,
  km_final: 2,
  sentido: "crescente",
  pista: "principal",
  faixa: "1",
  latitude: 0,
  longitude: 0,
  geom: null,
} as never;

const producaoPayload = (valor: number | null): ProducaoEtapaInsertPayload =>
  ({
    periodo_medicao_id: "per1",
    empreiteira_id: "e1",
    etapa_servico: "capa_asfaltica",
    etapa_outro_descricao: null,
    quantidade: 10,
    unidade: "m2",
    valor_unitario: valor,
  }) as never;

beforeEach(() => {
  h.selects.length = 0;
  h.inserts.length = 0;
  h.rpc.mockClear();
  h.rpcResult.error = null;
  h.views.data = [];
  h.views.error = null;
  h.producaoRows = [linha];
});

describe("listProducaoByPeriodo — sem a coluna restrita", () => {
  it("nunca pede valor_unitario nem * à tabela, nem lê a view de quem não pode ver", async () => {
    const r = await listProducaoByPeriodo("per1", "o1");
    const doTabela = h.selects.filter((s) => s.tabela === "producao_etapa");
    expect(doTabela.length).toBeGreaterThan(0);
    for (const s of doTabela) {
      expect(s.cols).not.toMatch(/valor_unitario/);
      expect(s.cols).not.toMatch(/\*/);
    }
    expect(h.selects.some((s) => s.tabela === "vw_producao_valor")).toBe(false);
    expect(r.rows[0].valor_unitario).toBeNull();
    expect(r.kpis.valor_total).toBeNull();
  });

  it("quem pode ver: lê a view e junta o valor por id; KPI soma quantidade x valor", async () => {
    h.views.data = [{ id: "pe1", obra_id: "o1", periodo_id: "per1", valor_unitario: 5 }];
    const r = await listProducaoByPeriodo("per1", "o1", true);
    expect(h.selects.some((s) => s.tabela === "vw_producao_valor")).toBe(true);
    expect(r.rows[0].valor_unitario).toBe(5);
    expect(r.kpis.valor_total).toBe(50);
    for (const s of h.selects.filter((x) => x.tabela === "producao_etapa")) {
      expect(s.cols).not.toMatch(/valor_unitario/);
    }
  });

  it("erro na view: a listagem continua, sem valor", async () => {
    h.views.error = { message: "falha" };
    const r = await listProducaoByPeriodo("per1", "o1", true);
    expect(r.rows).toHaveLength(1);
    expect(r.rows[0].valor_unitario).toBeNull();
  });
});

describe("createProducaoEtapa — valor só pela RPC", () => {
  it("gestor com valor: insere sem valor_unitario e depois chama producao_definir_valor", async () => {
    const r = await createProducaoEtapa("o1", trechoPayload, producaoPayload(12.5));
    expect(r.error).toBeUndefined();
    const ins = h.inserts.find((i) => i.tabela === "producao_etapa")!;
    expect(ins.payload).not.toHaveProperty("valor_unitario");
    expect(h.rpc).toHaveBeenCalledWith("producao_definir_valor", { p_id: "producao_etapa-novo", p_valor: 12.5 });
  });

  it("sem valor: não chama a RPC", async () => {
    const r = await createProducaoEtapa("o1", trechoPayload, producaoPayload(null));
    expect(r.id).toBe("producao_etapa-novo");
    expect(h.rpc).not.toHaveBeenCalled();
  });

  it("RPC falha depois da inserção: avisa que o lançamento foi salvo sem valor", async () => {
    h.rpcResult.error = { code: "23514", message: "periodo nao aberto" };
    const r = await createProducaoEtapa("o1", trechoPayload, producaoPayload(12.5));
    expect(r.id).toBe("producao_etapa-novo");
    expect(r.error).toBeUndefined();
    expect(r.aviso).toBe("O lançamento foi salvo sem o valor em reais. O gestor ou o administrador informa o valor na lista de produção.");
  });
});

describe("definirValorProducao — valor depois do lançamento, pela RPC", () => {
  it("chama producao_definir_valor com o id e o valor", async () => {
    const r = await definirValorProducao("pe1", 12.5);
    expect(r).toEqual({});
    expect(h.rpc).toHaveBeenCalledWith("producao_definir_valor", { p_id: "pe1", p_valor: 12.5 });
  });

  it.each([
    ["42501", /permiss/i],
    ["23514", /fechado|aberto|inv/i],
    ["22023", /2 casas/i],
  ])("erro %s do banco vira frase em português", async (code, frase) => {
    h.rpcResult.error = { code, message: "x" };
    const r = await definirValorProducao("pe1", 12.5);
    expect(r.error).toMatch(frase);
  });

  it("erro desconhecido: frase padrão", async () => {
    h.rpcResult.error = { code: "XX000", message: "x" };
    const r = await definirValorProducao("pe1", 12.5);
    expect(r.error).toMatch(/não foi possível/i);
  });
});
