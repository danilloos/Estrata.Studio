import { beforeEach, describe, expect, it, vi } from "vitest";

/** 0242: ligação do aplicativo com as funções da contestação. As regras de verdade moram no banco (suíte RLS). */
const h = vi.hoisted(() => ({
  rpc: vi.fn(),
  notificarContestacao: vi.fn(),
  notificarResposta: vi.fn(),
  notificarResponsavel: vi.fn(),
  tabelas: {} as Record<string, Record<string, unknown>[]>,
  erro: null as unknown,
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/logger", () => ({ logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn() } }));
vi.mock("@/lib/tenant", () => ({ resolveTenantId: async () => "t1" }));
vi.mock("../../queries", () => ({ createTarefa: vi.fn(), listMembrosObra: vi.fn() }));
vi.mock("@/lib/notifications/templates", () => ({
  notificarContestacaoNc: h.notificarContestacao,
  notificarRespostaContestacaoNc: h.notificarResposta,
  notificarResponsavelNc: h.notificarResponsavel,
}));

function cliente(comErro: boolean) {
  return {
    rpc: h.rpc,
    from: (t: string) => {
      const filtros: ((r: Record<string, unknown>) => boolean)[] = [];
      const b: Record<string, unknown> = {};
      b.select = () => b;
      b.order = () => b;
      b.eq = (c: string, v: unknown) => (filtros.push((r) => r[c] === v), b);
      b.is = (c: string, v: unknown) => (filtros.push((r) => (r[c] ?? null) === v), b);
      b.in = (c: string, v: unknown[]) => (filtros.push((r) => v.includes(r[c])), b);
      const linhas = () => (h.tabelas[t] ?? []).filter((r) => filtros.every((f) => f(r)));
      b.maybeSingle = async () => ({ data: linhas()[0] ?? null, error: null });
      b.then = (res: (v: unknown) => unknown) =>
        Promise.resolve(comErro && h.erro ? { data: null, error: h.erro } : { data: linhas(), error: null }).then(res);
      return b;
    },
  };
}
vi.mock("@/lib/supabase-server", () => ({ createServerClient: async () => cliente(true) }));
vi.mock("@/lib/supabase-admin", () => ({ createAdminClient: () => cliente(false) }));

import { contestarNc, linhaDoTempoNc, listContestacoesNc, responderContestacaoNc } from "../queries";

const pedido = {
  id: "c1", tarefa_id: "nc1", etapa_no_pedido: "encerrada", texto: "O reparo soltou.", feito_por: "l1", feito_em: "2026-12-20T12:00:00Z",
  prazo: "2026-12-27", decisao: "pendente", respondido_por: null, respondido_em: null, resposta: null, nc_nova_id: null,
};

beforeEach(() => {
  vi.clearAllMocks();
  h.erro = null;
  for (const f of [h.notificarContestacao, h.notificarResposta, h.notificarResponsavel]) f.mockResolvedValue(undefined);
  h.tabelas = {
    tarefa: [{ id: "nc1", tenant_id: "t1", obra_id: "o1", numero: "NC-2026-0003", titulo: "GC baixo" }],
    obra: [{ id: "o1", projeto_id: "p1" }],
    projeto_membership: [
      { projeto_id: "p1", user_id: "g1", role: "gestor" },
      { projeto_id: "p1", user_id: "g2", role: "gestor" },
      { projeto_id: "p1", user_id: "l1", role: "leitor" },
    ],
    app_user: [
      { id: "g1", tenant_id: "t1", nome: "Gestor Um", email: "g1@x", is_tenant_admin: false },
      { id: "g2", tenant_id: "t1", nome: "Gestor Dois", email: "g2@x", is_tenant_admin: false },
      { id: "l1", tenant_id: "t1", nome: "Leitor Um", email: "l1@x", is_tenant_admin: false },
      { id: "a1", tenant_id: "t1", nome: "Admin", email: "a@x", is_tenant_admin: true },
      { id: "z1", tenant_id: "t2", nome: "Outro cliente", email: "z@x", is_tenant_admin: true },
    ],
    nc_contestacao: [pedido],
    tarefa_atribuicao: [],
  };
});

describe("contestarNc", () => {
  it("chama a função do banco e avisa gestores e administradores do cliente, nunca quem contestou", async () => {
    h.rpc.mockResolvedValue({ data: "c1", error: null });
    expect(await contestarNc({ tarefaId: "nc1", texto: "O reparo soltou.", autorId: "l1" })).toEqual({ ok: true });
    expect(h.rpc).toHaveBeenCalledWith("nc_contestar", { p_tarefa: "nc1", p_texto: "O reparo soltou." });
    expect(h.notificarContestacao.mock.calls.map((x) => x[0].email).sort()).toEqual(["a@x", "g1@x", "g2@x"]);
    expect(h.notificarContestacao.mock.calls[0][0]).toMatchObject({
      numero: "NC-2026-0003", autor: "Leitor Um", reabertura: true, prazo: "2026-12-27", texto: "O reparo soltou.", tarefaId: "nc1",
    });
  });
  it("e-mail que falha não desfaz o pedido; erro do banco vira frase e não manda e-mail", async () => {
    h.rpc.mockResolvedValue({ data: "c1", error: null });
    h.notificarContestacao.mockRejectedValue(new Error("smtp"));
    expect(await contestarNc({ tarefaId: "nc1", texto: "x", autorId: "l1" })).toEqual({ ok: true });
    h.notificarContestacao.mockClear();
    h.rpc.mockResolvedValue({ data: null, error: { code: "23514", message: "Você já tem um pedido sem resposta nesta NC." } });
    expect(await contestarNc({ tarefaId: "nc1", texto: "x", autorId: "l1" })).toEqual({
      ok: false, error: "Você já tem um pedido sem resposta nesta NC.",
    });
    expect(h.notificarContestacao).not.toHaveBeenCalled();
  });
});

describe("responderContestacaoNc", () => {
  const agora = "2026-12-22T10:00:00Z";
  const aceita = { ...pedido, decisao: "aceita", respondido_por: "g1", respondido_em: agora, resposta: "Procede.", nc_nova_id: "nc2" };
  const nova = { id: "nc2", tenant_id: "t1", obra_id: "o1", numero: "NC-2026-0009", titulo: "GC baixo", criado_em: agora };
  const args = { contestacaoId: "c1", aceitar: true, resposta: "Procede.", quemId: "g1" };

  it("aceita com NC nova: avisa quem contestou com o número novo e o responsável da NC nova, menos quem respondeu", async () => {
    h.rpc.mockResolvedValue({ data: "nc2", error: null });
    h.tabelas.nc_contestacao = [aceita];
    h.tabelas.tarefa.push(nova);
    h.tabelas.tarefa_atribuicao = [
      { tarefa_id: "nc2", papel: "responsavel", user_id: "g1", removido_em: null },
      { tarefa_id: "nc2", papel: "responsavel", user_id: "g2", removido_em: null },
      { tarefa_id: "nc2", papel: "responsavel", user_id: "a1", removido_em: "2026-12-22T10:00:00Z" },
      { tarefa_id: "nc2", papel: "apoio", user_id: "l1", removido_em: null },
    ];
    expect(await responderContestacaoNc(args)).toEqual({ ok: true });
    expect(h.rpc).toHaveBeenCalledWith("nc_contestacao_responder", { p_id: "c1", p_aceitar: true, p_resposta: "Procede." });
    expect(h.notificarResposta.mock.calls[0][0]).toMatchObject({
      email: "l1@x", numero: "NC-2026-0003", aceita: true, quem: "Gestor Um", resposta: "Procede.",
      ncNova: { id: "nc2", numero: "NC-2026-0009" },
    });
    expect(h.notificarResponsavel.mock.calls.map((x) => x[0])).toEqual([
      expect.objectContaining({ email: "g2@x", numero: "NC-2026-0009", quemPassou: "Gestor Um", tarefaId: "nc2" }),
    ]);
  });
  it("o pedido apontou para NC que já existia: ninguém é avisado de novo como responsável", async () => {
    h.rpc.mockResolvedValue({ data: "nc2", error: null });
    h.tabelas.nc_contestacao = [aceita];
    h.tabelas.tarefa.push({ ...nova, criado_em: "2026-12-21T10:00:00Z" });
    h.tabelas.tarefa_atribuicao = [{ tarefa_id: "nc2", papel: "responsavel", user_id: "g2", removido_em: null }];
    await responderContestacaoNc(args);
    expect(h.notificarResposta).toHaveBeenCalledTimes(1);
    expect(h.notificarResponsavel).not.toHaveBeenCalled();
  });
  it("recusada: avisa quem contestou, sem NC nova", async () => {
    h.rpc.mockResolvedValue({ data: null, error: null });
    h.tabelas.nc_contestacao = [{ ...aceita, decisao: "recusada", nc_nova_id: null }];
    expect(await responderContestacaoNc({ ...args, aceitar: false })).toEqual({ ok: true });
    expect(h.notificarResposta.mock.calls[0][0]).toMatchObject({ aceita: false, ncNova: null });
  });
  it("erro do banco vira frase, sem e-mail", async () => {
    h.rpc.mockResolvedValue({ data: null, error: { code: "42501", message: "x" } });
    expect(await responderContestacaoNc(args)).toMatchObject({ ok: false, error: expect.stringMatching(/gestor da obra/i) });
    expect(h.notificarResposta).not.toHaveBeenCalled();
  });
});

describe("listContestacoesNc", () => {
  it("agrupa por NC, mais nova primeiro, com nomes e número da NC nova", async () => {
    h.tabelas.nc_contestacao = [
      { ...pedido, id: "velha", feito_em: "2026-12-01T12:00:00Z", decisao: "aceita", respondido_por: "g1", respondido_em: "2026-12-02T12:00:00Z", resposta: "Procede.", nc_nova_id: "nc2" },
      pedido,
    ];
    h.tabelas.tarefa.push({ id: "nc2", numero: "NC-2026-0009" });
    const m = await listContestacoesNc(["nc1", "nc7"]);
    expect(m.get("nc1")?.map((x) => x.id)).toEqual(["c1", "velha"]);
    expect(m.get("nc1")?.[1]).toMatchObject({ feito_por_nome: "Leitor Um", respondido_por_nome: "Gestor Um", nc_nova_numero: "NC-2026-0009" });
    expect(m.has("nc7")).toBe(false);
  });
  it("banco sem a tabela devolve vazio e o quadro segue", async () => {
    h.erro = { code: "42P01", message: "relation does not exist" };
    expect((await listContestacoesNc(["nc1"])).size).toBe(0);
  });
});

describe("linhaDoTempoNc", () => {
  it("devolve as linhas do banco; erro vira aviso, não lista vazia", async () => {
    const linhas = [{ ordem: 1, evento: "abertura", quando: "2026-12-01T12:00:00Z" }];
    h.rpc.mockResolvedValue({ data: linhas, error: null });
    expect(await linhaDoTempoNc("nc1")).toEqual({ ok: true, itens: linhas });
    expect(h.rpc).toHaveBeenCalledWith("nc_linha_do_tempo", { p_tarefa: "nc1" });
    h.rpc.mockResolvedValue({ data: null, error: { code: "42501", message: "x" } });
    expect(await linhaDoTempoNc("nc1")).toEqual({ ok: false });
  });
});
