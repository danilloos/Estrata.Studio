import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * 0230: troca do responsável da NC (feita no aplicativo, sobre `tarefa_atribuicao`) e lista de fichas reprovadas
 * sem NC em aberto. As regras de quem pode o banco já dá (RLS); aqui se prova a sequência e os filtros.
 */
const h = vi.hoisted(() => ({
  membros: vi.fn(),
  avisoResponsavel: vi.fn(),
  upserts: [] as unknown[],
  updates: [] as { tabela: string; valores: unknown; filtros: [string, unknown][]; ou: [string, unknown][] }[],
  tabelas: {} as Record<string, unknown[]>,
  erroUpsert: null as unknown,
  /** Erro de leitura por tabela (`select`). */
  erroLeitura: {} as Record<string, unknown>,
  /** Chamadas de `in` por tabela: quantos ids em cada. */
  lotesIn: [] as { tabela: string; n: number }[],
  /** Limite pedido por tabela. */
  limites: {} as Record<string, number>,
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/logger", () => ({ logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn() } }));
vi.mock("@/lib/tenant", () => ({ resolveTenantId: async () => "t1" }));
vi.mock("@/lib/supabase-admin", () => ({ createAdminClient: () => ({}) }));
vi.mock("@/lib/notifications/templates", () => ({
  notificarNcAberta: vi.fn(),
  notificarPedidoCancelamentoNc: vi.fn(),
  notificarDecisaoCancelamentoNc: vi.fn(),
  notificarResponsavelNc: h.avisoResponsavel,
}));
vi.mock("../../queries", () => ({ createTarefa: vi.fn(), listMembrosObra: h.membros }));
vi.mock("@/lib/supabase-server", () => ({
  createServerClient: async () => ({
    from: (t: string) => {
      const filtros: [string, unknown][] = [];
      const ou: [string, unknown][] = [];
      let valores: unknown = undefined;
      const b: Record<string, unknown> = {};
      for (const op of ["select", "order"]) b[op] = () => b;
      b.eq = (c: string, v: unknown) => (filtros.push([c, v]), b);
      b.neq = (c: string, v: unknown) => (ou.push([c, v]), b);
      b.is = (c: string, v: unknown) => (filtros.push([c, v]), b);
      b.in = (c: string, v: unknown) => (h.lotesIn.push({ tabela: t, n: (v as unknown[]).length }), filtros.push([c, v]), b);
      b.limit = (n: number) => ((h.limites[t] = n), b);
      b.not = () => b;
      b.update = (v: unknown) => ((valores = v), b);
      b.upsert = async (v: unknown) => (h.upserts.push(v), { error: h.erroUpsert });
      const linhas = () =>
        (h.tabelas[t] ?? []).filter((r) =>
          filtros.every(([c, v]) => {
            const x = (r as Record<string, unknown>)[c];
            return Array.isArray(v) ? v.includes(x) : v === null ? x == null : x === v;
          })
        );
      b.maybeSingle = async () => ({ data: linhas()[0] ?? null, error: null });
      b.then = (res: (v: unknown) => unknown) => {
        if (valores !== undefined) h.updates.push({ tabela: t, valores, filtros, ou });
        if (valores === undefined && h.erroLeitura[t]) return Promise.resolve({ data: null, error: h.erroLeitura[t] }).then(res);
        return Promise.resolve({ data: valores !== undefined ? null : linhas(), error: null }).then(res);
      };
      return b;
    },
  }),
}));

import { listFichasReprovadasSemNc, transferirResponsavelNc } from "../queries";

beforeEach(() => {
  vi.clearAllMocks();
  h.upserts.length = 0;
  h.updates.length = 0;
  h.erroUpsert = null;
  h.erroLeitura = {};
  h.lotesIn.length = 0;
  h.limites = {};
  h.avisoResponsavel.mockResolvedValue(undefined);
  h.tabelas = {
    tarefa: [{ id: "nc1", tenant_id: "t1", obra_id: "o1", etapa_nc: "aberta", origem_tipo: "nc", origem_id: "f1" }],
  };
  h.membros.mockResolvedValue([
    { user_id: "g1", nome: "Gestor", email: "g@x", role: "gestor", ve_relatorios: true },
    { user_id: "e1", nome: "Engenheiro", email: "e@x", role: "engenheiro", ve_relatorios: true },
    { user_id: "l1", nome: "Leitor", email: "l@x", role: "leitor", ve_relatorios: true },
    { user_id: "p1", nome: "Apontador", email: "p@x", role: "apontador", ve_relatorios: false },
  ]);
});

describe("transferirResponsavelNc", () => {
  it("põe a nova pessoa como responsável e tira as outras responsáveis ativas", async () => {
    const r = await transferirResponsavelNc({ tarefaId: "nc1", novoUserId: "e1", porUserId: "g1" });
    expect(r).toEqual({ ok: true });
    expect(h.upserts).toEqual([
      expect.objectContaining({ tarefa_id: "nc1", user_id: "e1", tenant_id: "t1", papel: "responsavel", atribuido_por: "g1", removido_em: null }),
    ]);
    const baixa = h.updates.find((u) => u.tabela === "tarefa_atribuicao");
    expect(baixa?.valores).toEqual({ removido_em: expect.any(String) });
    expect(baixa?.filtros).toEqual(expect.arrayContaining([["tarefa_id", "nc1"], ["papel", "responsavel"], ["removido_em", null]]));
    expect(baixa?.ou).toEqual([["user_id", "e1"]]);
  });
  it("avisa por e-mail a nova pessoa, dizendo quem passou a NC", async () => {
    h.tabelas.tarefa = [{ id: "nc1", tenant_id: "t1", obra_id: "o1", etapa_nc: "aberta", origem_tipo: "nc", numero: "NC-2026-0007", titulo: "Ficha reprovada" }];
    await transferirResponsavelNc({ tarefaId: "nc1", novoUserId: "e1", porUserId: "g1" });
    expect(h.avisoResponsavel).toHaveBeenCalledTimes(1);
    expect(h.avisoResponsavel).toHaveBeenCalledWith(
      expect.objectContaining({ email: "e@x", nome: "Engenheiro", quemPassou: "Gestor", numero: "NC-2026-0007", titulo: "Ficha reprovada", tarefaId: "nc1" })
    );
  });
  it("falha do e-mail só fica no registro: a troca vale", async () => {
    h.avisoResponsavel.mockRejectedValue(new Error("smtp fora"));
    expect(await transferirResponsavelNc({ tarefaId: "nc1", novoUserId: "e1", porUserId: "g1" })).toEqual({ ok: true });
  });
  it("sem troca (erro ao gravar), ninguém é avisado", async () => {
    h.erroUpsert = { code: "42501", message: "x" };
    await transferirResponsavelNc({ tarefaId: "nc1", novoUserId: "e1", porUserId: "g1" });
    expect(h.avisoResponsavel).not.toHaveBeenCalled();
  });
  it("só depois de gravar a nova pessoa (nunca fica sem responsável se o upsert falhar)", async () => {
    h.erroUpsert = { code: "42501", message: "x" };
    const r = await transferirResponsavelNc({ tarefaId: "nc1", novoUserId: "e1", porUserId: "g1" });
    expect(r.ok).toBe(false);
    expect(h.updates.find((u) => u.tabela === "tarefa_atribuicao")).toBeUndefined();
  });
  it("recusa quem não tem acesso a NC, leitor e quem não é da obra", async () => {
    expect(await transferirResponsavelNc({ tarefaId: "nc1", novoUserId: "p1", porUserId: "g1" })).toMatchObject({ ok: false });
    expect(await transferirResponsavelNc({ tarefaId: "nc1", novoUserId: "l1", porUserId: "g1" })).toMatchObject({
      ok: false,
      error: expect.stringMatching(/leitor/i),
    });
    expect(await transferirResponsavelNc({ tarefaId: "nc1", novoUserId: "zz", porUserId: "g1" })).toMatchObject({
      ok: false,
      error: expect.stringMatching(/não participa/i),
    });
    expect(h.upserts).toEqual([]);
  });
  it("NC encerrada ou cancelada nunca muda", async () => {
    h.tabelas.tarefa = [{ id: "nc1", tenant_id: "t1", obra_id: "o1", etapa_nc: "cancelada", origem_tipo: "nc" }];
    expect(await transferirResponsavelNc({ tarefaId: "nc1", novoUserId: "e1", porUserId: "g1" })).toMatchObject({
      ok: false,
      error: expect.stringMatching(/encerrada ou cancelada/i),
    });
    expect(h.upserts).toEqual([]);
  });
});

describe("listFichasReprovadasSemNc", () => {
  beforeEach(() => {
    h.tabelas = {
      ficha_en_saio: [
        { id: "f1", codigo_exibicao: "FE-1", fe_code: "FE20", obra: "Obra A", obra_id: "o1", status: "reprovado", criado_em: "2026-12-01T00:00:00Z", excluido_em: null },
        { id: "f2", codigo_exibicao: "FE-2", fe_code: "FE02", obra: "Obra A", obra_id: "o1", status: "reprovado", criado_em: "2026-12-02T00:00:00Z", excluido_em: null },
        { id: "f3", codigo_exibicao: "FE-3", fe_code: "FE02", obra: "Obra A", obra_id: "o1", status: "reprovado", criado_em: "2026-12-03T00:00:00Z", excluido_em: null },
      ],
      tarefa: [
        { id: "ncA", origem_tipo: "nc", origem_id: "f1", etapa_nc: "aberta", excluido_em: null },
        { id: "ncB", origem_tipo: "nc", origem_id: "f2", etapa_nc: "cancelada", excluido_em: null },
      ],
    };
  });
  it("lista a ficha sem NC e a que só tem NC cancelada; a com NC em aberto fica de fora", async () => {
    const r = await listFichasReprovadasSemNc({ obraId: "o1" });
    expect(r).toMatchObject({ erro: false, limitado: false });
    expect(r.fichas.map((f) => f.id).sort()).toEqual(["f2", "f3"]);
    expect(r.fichas[0]).toMatchObject({ codigo: expect.any(String), feCode: expect.any(String) });
  });
  it("ficha validada com resultado Não conforme e sem NC também entra; a conforme não (DECISÃO-364)", async () => {
    const base = { fe_code: "FE02", obra: "Obra A", obra_id: "o1", status: "validado", excluido_em: null };
    h.tabelas.ficha_en_saio.push(
      { ...base, id: "v1", codigo_exibicao: "FE-4", criado_em: "2026-12-04T00:00:00Z", resultado_calc: { gc_status: 0 } },
      { ...base, id: "v2", codigo_exibicao: "FE-5", criado_em: "2026-12-05T00:00:00Z", resultado_calc: { gc_status: 1 } },
      { ...base, id: "v3", codigo_exibicao: "FE-6", criado_em: "2026-12-06T00:00:00Z", resultado_calc: null }
    );
    const r = await listFichasReprovadasSemNc({ obraId: "o1" });
    expect(r.fichas.map((f) => f.id).sort()).toEqual(["f2", "f3", "v1"]);
    expect(r.fichas[0].id).toBe("v1");
  });
  it("B3b: falha ao ler as fichas ou as NC vira erro visível, não lista vazia", async () => {
    h.erroLeitura.ficha_en_saio = { code: "XX000", message: "boom" };
    expect(await listFichasReprovadasSemNc({ obraId: "o1" })).toEqual({ fichas: [], erro: true, limitado: false });
    h.erroLeitura = { tarefa: { code: "XX000", message: "boom" } };
    expect(await listFichasReprovadasSemNc({ obraId: "o1" })).toEqual({ fichas: [], erro: true, limitado: false });
  });
  it("B3b: a leitura tem limite explícito e as NC são buscadas em lotes pequenos", async () => {
    h.tabelas.ficha_en_saio = Array.from({ length: 250 }, (_, i) => ({
      id: `g${i}`, codigo_exibicao: `FE-${i}`, fe_code: "FE02", obra: "Obra A", obra_id: "o1", status: "reprovado",
      criado_em: "2026-12-03T00:00:00Z", excluido_em: null,
    }));
    const r = await listFichasReprovadasSemNc({ obraId: "o1" });
    expect(h.limites.ficha_en_saio).toBeGreaterThan(0);
    const lotes = h.lotesIn.filter((l) => l.tabela === "tarefa");
    expect(lotes.length).toBeGreaterThan(1);
    expect(Math.max(...lotes.map((l) => l.n))).toBeLessThanOrEqual(100);
    expect(r.fichas).toHaveLength(250);
  });
  it("B3b: ao bater no limite, avisa que a lista foi cortada", async () => {
    h.tabelas.ficha_en_saio = Array.from({ length: 5 }, (_, i) => ({
      id: `g${i}`, codigo_exibicao: `FE-${i}`, fe_code: "FE02", obra: "Obra A", obra_id: "o1", status: "reprovado",
      criado_em: "2026-12-03T00:00:00Z", excluido_em: null,
    }));
    const r = await listFichasReprovadasSemNc({ obraId: "o1", limite: 5 });
    expect(r.limitado).toBe(true);
  });
});
