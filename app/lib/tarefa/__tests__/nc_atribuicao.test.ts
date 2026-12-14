import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * Item 1 (campo): NC não vai para fiscal de usina nem para apontador.
 * Tarefa comum (não NC) continua podendo ir para o campo.
 */

const h = vi.hoisted(() => ({
  tarefa: { id: "t1", status: "aberta", tenant_id: "ten-1", concluida_por: null, obra_id: "obra-1", origem_tipo: "nc" } as Record<string, unknown>,
  membros: [] as { user_id: string; role: string; app_user: { nome: string; email: string; is_tenant_admin?: boolean } }[],
  escritas: [] as string[],
  notificar: vi.fn(),
}));

function chain(resultado: () => unknown, tabela: string): Record<string, unknown> {
  const c: Record<string, unknown> = {};
  for (const m of ["select", "eq", "is", "in", "order", "maybeSingle"]) c[m] = () => c;
  for (const m of ["update", "upsert", "insert"]) {
    c[m] = () => {
      h.escritas.push(`${tabela}.${m}`);
      return c;
    };
  }
  c.then = (ok: (v: unknown) => unknown) => Promise.resolve({ data: resultado(), error: null }).then(ok);
  return c;
}

const supabase = {
  from: (tabela: string) => {
    if (tabela === "tarefa") return chain(() => h.tarefa, tabela);
    if (tabela === "obra") return chain(() => ({ projeto_id: "proj-1", nome: "Obra Exemplo" }), tabela);
    if (tabela === "projeto_membership") return chain(() => h.membros, tabela);
    return chain(() => [], tabela);
  },
};

vi.mock("server-only", () => ({}));
vi.mock("@/lib/logger", () => ({ logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn() } }));
vi.mock("@/lib/supabase-server", () => ({ createServerClient: async () => supabase }));
vi.mock("@/lib/tenant", () => ({ resolveTenantId: async () => "ten-1" }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => ({ id: "gestor-1" }) }));
vi.mock("@/lib/notifications/templates", () => ({
  notificarAtribuicaoTarefa: h.notificar,
  notificarMencaoTarefa: vi.fn(),
}));

import { createTarefa, listMembrosObra, updateTarefa } from "../queries";
import { atribuicaoNcRecusada, SEM_ACESSO_NC_RESPONSAVEL } from "../nc/atribuicao";

const GESTOR = "00000000-0000-4000-8000-000000000001";
const FISCAL = "00000000-0000-4000-8000-000000000002";
const APONTADOR = "00000000-0000-4000-8000-000000000003";
const OPERADOR = "00000000-0000-4000-8000-000000000004";
const ADMIN_CLIENTE = "00000000-0000-4000-8000-000000000005";

const linha = (user_id: string, role: string, nome: string, is_tenant_admin = false) => ({
  user_id,
  role,
  app_user: { nome, email: `${nome.toLowerCase()}@exemplo.com.br`, is_tenant_admin },
});

const values = (responsaveis: string[], apoios: string[] = []) => ({
  titulo: "Tratar NC do lote",
  descricao: "",
  prioridade: "alta" as const,
  data_inicio_planejada: "",
  data_fim_planejada: "",
  responsaveis,
  apoios,
});

beforeEach(() => {
  h.escritas = [];
  h.notificar.mockReset();
  h.tarefa = { id: "t1", status: "aberta", tenant_id: "ten-1", concluida_por: null, obra_id: "obra-1", origem_tipo: "nc" };
  h.membros = [
    linha(GESTOR, "gestor", "Gestor"),
    linha(FISCAL, "fiscal_usina", "Fiscal"),
    linha(APONTADOR, "apontador", "Apontador"),
    linha(OPERADOR, "operador", "Operador"),
    linha(ADMIN_CLIENTE, "fiscal_usina", "AdminCliente", true),
  ];
});

describe("lista de pessoas da obra", () => {
  it("marca quem não vê relatórios (fiscal da usina e apontador); admin do cliente vê", async () => {
    const r = await listMembrosObra("obra-1");
    const veRel = Object.fromEntries(r.map((m) => [m.nome, m.ve_relatorios]));
    expect(veRel).toEqual({ Gestor: true, Fiscal: false, Apontador: false, Operador: true, AdminCliente: true });
  });
});

describe("atribuicaoNcRecusada", () => {
  const membros = [
    { user_id: GESTOR, nome: "Gestor", email: "", role: "gestor", ve_relatorios: true },
    { user_id: FISCAL, nome: "Fiscal", email: "", role: "fiscal_usina", ve_relatorios: false },
    { user_id: APONTADOR, nome: "Apontador", email: "", role: "apontador", ve_relatorios: false },
  ];

  it("recusa fiscal e apontador com a frase combinada", () => {
    expect(atribuicaoNcRecusada(membros, [FISCAL])).toBe(
      "Esta pessoa não tem acesso a não conformidades. Escolha outra pessoa."
    );
    expect(SEM_ACESSO_NC_RESPONSAVEL).toBe("Esta pessoa não tem acesso a não conformidades. Escolha outra pessoa.");
    expect(atribuicaoNcRecusada(membros, [GESTOR, APONTADOR])).toBe(SEM_ACESSO_NC_RESPONSAVEL);
  });

  it("aceita quem vê relatórios e lista vazia", () => {
    expect(atribuicaoNcRecusada(membros, [GESTOR])).toBeNull();
    expect(atribuicaoNcRecusada(membros, [])).toBeNull();
  });
});

describe("updateTarefa (action de editar responsável/apoio)", () => {
  it("NC: recusa fiscal como responsável e não grava nada", async () => {
    const r = await updateTarefa("t1", values([FISCAL]));
    expect(r).toEqual({ ok: false, error: SEM_ACESSO_NC_RESPONSAVEL });
    expect(h.escritas).toEqual([]);
  });

  it("NC: recusa apontador como apoio, mesmo com um responsável válido", async () => {
    const r = await updateTarefa("t1", values([GESTOR], [APONTADOR]));
    expect(r).toEqual({ ok: false, error: SEM_ACESSO_NC_RESPONSAVEL });
    expect(h.escritas).toEqual([]);
  });

  it("NC: aceita gestor e operador", async () => {
    const r = await updateTarefa("t1", values([GESTOR], [OPERADOR]));
    expect(r).toEqual({ ok: true, id: "t1" });
    expect(h.escritas).toContain("tarefa_atribuicao.upsert");
  });

  it("tarefa comum (não NC): fiscal e apontador continuam podendo ser atribuídos", async () => {
    h.tarefa = { ...h.tarefa, origem_tipo: "manual" };
    const r = await updateTarefa("t1", values([FISCAL], [APONTADOR]));
    expect(r).toEqual({ ok: true, id: "t1" });
    expect(h.escritas).toContain("tarefa_atribuicao.upsert");
  });
});

describe("createTarefa com origem NC (criação ou reuso)", () => {
  it("recusa fiscal como responsável de NC e não grava nada", async () => {
    const r = await createTarefa({
      obraId: "obra-1",
      values: values([FISCAL]),
      origem: { tipo: "nc", id: "ficha-1" },
      criadoPor: "gestor-1",
    });
    expect(r).toEqual({ ok: false, error: SEM_ACESSO_NC_RESPONSAVEL });
    expect(h.escritas).toEqual([]);
  });

  it("tarefa manual com fiscal segue valendo", async () => {
    h.tarefa = { ...h.tarefa, id: "novo", origem_tipo: "manual" };
    const r = await createTarefa({ obraId: "obra-1", values: values([FISCAL]), criadoPor: "gestor-1" });
    expect(r).toEqual({ ok: true, id: "novo" });
  });
});
