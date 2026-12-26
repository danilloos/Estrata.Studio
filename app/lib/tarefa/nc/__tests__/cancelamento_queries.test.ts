import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * 0230: ligação do aplicativo com as funções do pedido de cancelamento. As regras de verdade moram no banco
 * (suíte RLS); aqui se prova que o aplicativo chama a função certa com os argumentos certos, traduz o erro
 * pela classe (SQLSTATE), avisa a pessoa certa sem nunca travar o pedido, e que a leitura tolera banco antigo.
 */
const h = vi.hoisted(() => ({
  rpc: vi.fn(),
  notificarPedido: vi.fn(),
  notificarDecisao: vi.fn(),
  warn: vi.fn(),
  tabelas: {} as Record<string, unknown[]>,
  userTabelas: {} as Record<string, { data: unknown[] | null; error: unknown }>,
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/logger", () => ({ logger: { warn: h.warn, error: vi.fn(), info: vi.fn() } }));
vi.mock("@/lib/tenant", () => ({ resolveTenantId: async () => "t1" }));
vi.mock("../../queries", () => ({ createTarefa: vi.fn(), listMembrosObra: vi.fn() }));
vi.mock("@/lib/notifications/templates", () => ({
  notificarNcAberta: vi.fn(),
  notificarPedidoCancelamentoNc: h.notificarPedido,
  notificarDecisaoCancelamentoNc: h.notificarDecisao,
}));

function fake(tabelas: () => Record<string, unknown[]>, resultados?: () => Record<string, { data: unknown[] | null; error: unknown }>) {
  return {
    rpc: h.rpc,
    from: (t: string) => {
      const filtros: [string, unknown][] = [];
      const b: Record<string, unknown> = {};
      for (const op of ["select", "eq", "in", "order"]) {
        b[op] = (c?: string, v?: unknown) => (op === "eq" || op === "in" ? (filtros.push([c!, v]), b) : b);
      }
      const linhas = () =>
        (tabelas()[t] ?? []).filter((r) =>
          filtros.every(([c, v]) => {
            const x = (r as Record<string, unknown>)[c];
            return Array.isArray(v) ? v.includes(x) : x === v;
          })
        );
      b.maybeSingle = async () => ({ data: linhas()[0] ?? null, error: null });
      b.then = (res: (v: unknown) => unknown) =>
        Promise.resolve(resultados?.()[t] ?? { data: linhas(), error: null }).then(res);
      return b;
    },
  };
}

vi.mock("@/lib/supabase-server", () => ({ createServerClient: async () => fake(() => h.tabelas, () => h.userTabelas) }));
vi.mock("@/lib/supabase-admin", () => ({ createAdminClient: () => fake(() => h.tabelas) }));

import {
  contarOutrosDecisoresNc,
  decidirCancelamentoNc,
  listPedidosCancelamentoNc,
  listVoltasNc,
  pedirCancelamentoNc,
  retirarCancelamentoNc,
} from "../queries";

const entrada = { tarefaId: "nc1", categoria: "erro_digitacao", motivo: "Digitei errado.", evidencia: "Planilha 4.", duplicadaId: "" };

beforeEach(() => {
  vi.clearAllMocks();
  h.userTabelas = {};
  h.notificarPedido.mockResolvedValue(undefined);
  h.notificarDecisao.mockResolvedValue(undefined);
  h.tabelas = {
    tarefa: [{ id: "nc1", tenant_id: "t1", obra_id: "o1", numero: "NC-2026-0003", titulo: "GC baixo" }],
    obra: [{ id: "o1", projeto_id: "p1" }],
    projeto_membership: [
      { projeto_id: "p1", user_id: "g1", role: "gestor" },
      { projeto_id: "p1", user_id: "g2", role: "gestor" },
      { projeto_id: "p1", user_id: "f1", role: "fiscal_usina" },
    ],
    app_user: [
      { id: "g1", tenant_id: "t1", nome: "Gestor Um", email: "g1@x", is_tenant_admin: false },
      { id: "g2", tenant_id: "t1", nome: "Gestor Dois", email: "g2@x", is_tenant_admin: false },
      { id: "f1", tenant_id: "t1", nome: "Fiscal", email: "f@x", is_tenant_admin: false },
      { id: "a1", tenant_id: "t1", nome: "Admin", email: "a@x", is_tenant_admin: true },
      { id: "a2", tenant_id: "t2", nome: "Admin outro", email: "z@x", is_tenant_admin: true },
    ],
  };
});

describe("pedirCancelamentoNc", () => {
  it("chama nc_cancelamento_pedir com os argumentos e devolve o id do pedido", async () => {
    h.rpc.mockResolvedValue({ data: "ped1", error: null });
    const r = await pedirCancelamentoNc({ ...entrada, solicitanteId: "g1" });
    expect(r).toEqual({ ok: true, id: "ped1" });
    expect(h.rpc).toHaveBeenCalledWith("nc_cancelamento_pedir", {
      p_tarefa: "nc1",
      p_categoria: "erro_digitacao",
      p_motivo: "Digitei errado.",
      p_evidencia: "Planilha 4.",
      p_duplicada: null,
    });
  });
  it("duplicada leva o id da outra NC", async () => {
    h.rpc.mockResolvedValue({ data: "ped1", error: null });
    await pedirCancelamentoNc({ ...entrada, categoria: "duplicada", duplicadaId: "nc0", solicitanteId: "g1" });
    expect(h.rpc.mock.calls[0][1]).toMatchObject({ p_categoria: "duplicada", p_duplicada: "nc0" });
  });
  it("avisa os outros gestores e admins do cliente, nunca quem pediu, fiscal nem outro cliente", async () => {
    h.rpc.mockResolvedValue({ data: "ped1", error: null });
    await pedirCancelamentoNc({ ...entrada, solicitanteId: "g1" });
    const emails = h.notificarPedido.mock.calls.map((c) => c[0].email).sort();
    expect(emails).toEqual(["a@x", "g2@x"]);
    expect(h.notificarPedido.mock.calls[0][0]).toMatchObject({ numero: "NC-2026-0003", solicitante: "Gestor Um", tarefaId: "nc1" });
  });
  it("falha do e-mail só loga: o pedido já está gravado", async () => {
    h.rpc.mockResolvedValue({ data: "ped1", error: null });
    h.notificarPedido.mockRejectedValue(new Error("smtp"));
    const r = await pedirCancelamentoNc({ ...entrada, solicitanteId: "g1" });
    expect(r).toEqual({ ok: true, id: "ped1" });
  });
  it("erro do banco vira frase pela classe, sem e-mail", async () => {
    h.rpc.mockResolvedValue({ data: null, error: { code: "23505", message: "duplicate key" } });
    const r = await pedirCancelamentoNc({ ...entrada, solicitanteId: "g1" });
    expect(r).toMatchObject({ ok: false, error: expect.stringMatching(/já existe um pedido/i) });
    expect(h.notificarPedido).not.toHaveBeenCalled();
  });
});

describe("decidirCancelamentoNc", () => {
  const pedido = { id: "ped1", tarefa_id: "nc1", solicitado_por: "g1", categoria: "erro_digitacao" };
  beforeEach(() => {
    h.tabelas.nc_cancelamento_pedido = [pedido];
  });
  it("aceitar chama a função com p_aceitar true e avisa quem pediu", async () => {
    h.rpc.mockResolvedValue({ data: "aceito", error: null });
    const r = await decidirCancelamentoNc({ pedidoId: "ped1", aceitar: true, decisorId: "g2" });
    expect(r).toEqual({ ok: true, resultado: "aceito" });
    expect(h.rpc).toHaveBeenCalledWith("nc_cancelamento_decidir", { p_pedido: "ped1", p_aceitar: true, p_nota: null });
    expect(h.notificarDecisao.mock.calls[0][0]).toMatchObject({ email: "g1@x", aceito: true, decisor: "Gestor Dois" });
  });
  it("recusar leva a nota", async () => {
    h.rpc.mockResolvedValue({ data: "recusado", error: null });
    const r = await decidirCancelamentoNc({ pedidoId: "ped1", aceitar: false, nota: "A prova não confere.", decisorId: "g2" });
    expect(r).toEqual({ ok: true, resultado: "recusado" });
    expect(h.rpc.mock.calls[0][1]).toMatchObject({ p_aceitar: false, p_nota: "A prova não confere." });
    expect(h.notificarDecisao.mock.calls[0][0]).toMatchObject({ aceito: false, nota: "A prova não confere." });
  });
  it("quem pediu tentando conferir: o banco recusa (42501) e a frase explica", async () => {
    h.rpc.mockResolvedValue({ data: null, error: { code: "42501", message: "x" } });
    const r = await decidirCancelamentoNc({ pedidoId: "ped1", aceitar: true, decisorId: "g1" });
    expect(r).toMatchObject({ ok: false, error: expect.stringMatching(/outra pessoa precisa conferir/i) });
    expect(h.notificarDecisao).not.toHaveBeenCalled();
  });
});

describe("retirarCancelamentoNc", () => {
  it("chama nc_cancelamento_retirar", async () => {
    h.rpc.mockResolvedValue({ data: null, error: null });
    expect(await retirarCancelamentoNc("ped1")).toEqual({ ok: true });
    expect(h.rpc).toHaveBeenCalledWith("nc_cancelamento_retirar", { p_pedido: "ped1" });
  });
  it("erro vira frase", async () => {
    h.rpc.mockResolvedValue({ data: null, error: { code: "23514", message: "O pedido já foi decidido." } });
    expect(await retirarCancelamentoNc("ped1")).toEqual({ ok: false, error: "O pedido já foi decidido." });
  });
});

describe("contarOutrosDecisoresNc", () => {
  it("devolve o número do banco", async () => {
    h.rpc.mockResolvedValue({ data: 2, error: null });
    expect(await contarOutrosDecisoresNc("nc1")).toBe(2);
    expect(h.rpc).toHaveBeenCalledWith("nc_outros_decisores", { p_tarefa: "nc1" });
  });
  it("erro (banco antigo) devolve null, não zero: a tela não afirma que ninguém pode conferir", async () => {
    h.rpc.mockResolvedValue({ data: null, error: { code: "PGRST202", message: "x" } });
    expect(await contarOutrosDecisoresNc("nc1")).toBeNull();
  });
});

describe("listPedidosCancelamentoNc", () => {
  it("separa o pendente e o último recusado de cada NC, com nomes e número da duplicada", async () => {
    h.tabelas.nc_cancelamento_pedido = [
      { id: "p2", tarefa_id: "nc1", categoria: "duplicada", motivo: "m", evidencia: "e", nc_duplicada_id: "nc9", solicitado_por: "g1", solicitado_em: "2026-12-26T11:00:00Z", decisao: "pendente", decidido_por: null, decidido_em: null, nota_decisao: null },
      { id: "p1", tarefa_id: "nc1", categoria: "erro_digitacao", motivo: "m", evidencia: "e", nc_duplicada_id: null, solicitado_por: "g1", solicitado_em: "2026-12-25T11:00:00Z", decisao: "recusado", decidido_por: "g2", decidido_em: "2026-12-25T12:00:00Z", nota_decisao: "Não confere." },
    ];
    h.tabelas.tarefa.push({ id: "nc9", numero: "NC-2026-0001" });
    const m = await listPedidosCancelamentoNc(["nc1", "nc2"]);
    expect(m.get("nc1")?.pendente).toMatchObject({ id: "p2", solicitado_por_nome: "Gestor Um", nc_duplicada_numero: "NC-2026-0001" });
    expect(m.get("nc1")?.ultimaRecusa).toMatchObject({ id: "p1", decidido_por_nome: "Gestor Dois", nota_decisao: "Não confere." });
    expect(m.has("nc2")).toBe(false);
  });
  it("banco sem a tabela (erro) devolve mapa vazio e não derruba o quadro", async () => {
    h.userTabelas = { nc_cancelamento_pedido: { data: null, error: { code: "42P01", message: "relation does not exist" } } };
    const m = await listPedidosCancelamentoNc(["nc1"]);
    expect(m.size).toBe(0);
  });
});

describe("listVoltasNc", () => {
  it("agrupa por NC, mais antiga primeiro, com o nome de quem voltou", async () => {
    h.tabelas.tarefa_nc_retorno = [
      { id: "r2", tarefa_id: "nc1", de_etapa: "acao_corretiva", para_etapa: "analise_causa", motivo: "Causa errada.", feito_por: "g2", feito_em: "2026-12-26T11:00:00Z" },
      { id: "r1", tarefa_id: "nc1", de_etapa: "disposicao", para_etapa: "aberta", motivo: "Faltou dado.", feito_por: "g1", feito_em: "2026-12-25T11:00:00Z" },
    ];
    const m = await listVoltasNc(["nc1", "nc2"]);
    expect(m.get("nc1")?.map((v) => v.id)).toEqual(["r1", "r2"]);
    expect(m.get("nc1")?.[0]).toMatchObject({ de_etapa: "disposicao", para_etapa: "aberta", motivo: "Faltou dado.", feito_por_nome: "Gestor Um" });
    expect(m.has("nc2")).toBe(false);
  });
  it("banco sem a tabela (erro) devolve mapa vazio e não derruba o quadro", async () => {
    h.userTabelas = { tarefa_nc_retorno: { data: null, error: { code: "42P01", message: "relation does not exist" } } };
    expect((await listVoltasNc(["nc1"])).size).toBe(0);
  });
});
