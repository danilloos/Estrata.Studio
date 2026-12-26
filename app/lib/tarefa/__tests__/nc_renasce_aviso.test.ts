import { describe, it, expect, vi, beforeEach } from "vitest";

const m = vi.hoisted(() => ({
  rpc: vi.fn(),
  createTarefa: vi.fn(),
  listMembrosObra: vi.fn(),
  notificar: vi.fn(),
  from: vi.fn(),
  // Leitura pela conexão do dono: quem responde pela NC e os usuários de cada cliente.
  admin: { responsaveis: [] as string[], usuarios: [] as { id: string; nome: string; email: string; tenant_id: string; cancelada_em: string | null }[] },
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase-admin", () => ({
  createAdminClient: () => ({
    from: (tabela: string) => {
      const eqs: [string, unknown][] = [];
      let ids: string[] | null = null;
      const b: Record<string, unknown> = {};
      b.select = () => b;
      b.eq = (c: string, v: unknown) => (eqs.push([c, v]), b);
      b.is = (c: string, v: unknown) => (eqs.push([c, v]), b);
      b.in = (_c: string, v: string[]) => ((ids = v), b);
      b.then = (res: (v: unknown) => unknown) => {
        const data =
          tabela === "tarefa_atribuicao"
            ? m.admin.responsaveis.map((user_id) => ({ user_id }))
            : m.admin.usuarios.filter(
                (u) =>
                  (ids === null || ids.includes(u.id)) &&
                  eqs.every(([c, v]) => (u as Record<string, unknown>)[c] === v)
              );
        return Promise.resolve({ data, error: null }).then(res);
      };
      return b;
    },
  }),
}));
vi.mock("@/lib/logger", () => ({ logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn() } }));
vi.mock("@/lib/supabase-server", () => ({
  createServerClient: async () => ({ rpc: m.rpc, from: m.from }),
}));
vi.mock("@/lib/tenant", () => ({ resolveTenantId: async () => "tenant-1" }));
vi.mock("@/lib/notifications/templates", () => ({ notificarNcAberta: m.notificar }));
vi.mock("../queries", () => ({
  createTarefa: m.createTarefa,
  listMembrosObra: m.listMembrosObra,
}));

import { criarNcAutomatica } from "../nc/queries";

const args = {
  obraId: "obra-1",
  fichaId: "ficha-1",
  titulo: "NC FE22",
  descricao: "GC abaixo do limite",
  criadoPor: "user-1",
};

beforeEach(() => {
  vi.clearAllMocks();
  m.listMembrosObra.mockResolvedValue([{ user_id: "g1", role: "gestor", email: "g@exemplo.com.br", nome: "G" }]);
  m.admin.responsaveis = [];
  m.admin.usuarios = [{ id: "g1", nome: "G", email: "g@exemplo.com.br", tenant_id: "tenant-1", cancelada_em: null }];
  m.rpc.mockResolvedValue({ data: "NC-2026-0010", error: null });
});

describe("criarNcAutomatica — quem recebe o aviso de NC aberta", () => {
  const usuario = (id: string, tenant = "tenant-1") => ({ id, nome: `Nome ${id}`, email: `${id}@exemplo.com.br`, tenant_id: tenant, cancelada_em: null });
  beforeEach(() => {
    m.createTarefa.mockResolvedValue({ ok: true, id: "t-5" });
  });
  const emails = () => m.notificar.mock.calls.map((c) => c[0].email).sort();

  it("vai ao responsável atribuído e a gestor, administrador e dono da concessão, uma vez cada", async () => {
    m.listMembrosObra.mockResolvedValue([
      { user_id: "g1", role: "gestor", email: "g1@exemplo.com.br", nome: "G1" },
      { user_id: "a1", role: "admin", email: "a1@exemplo.com.br", nome: "A1" },
      { user_id: "o1", role: "owner", email: "o1@exemplo.com.br", nome: "O1" },
      { user_id: "op", role: "operador", email: "op@exemplo.com.br", nome: "Operador" },
    ]);
    m.admin.responsaveis = ["g1", "r1"];
    m.admin.usuarios = ["g1", "a1", "o1", "op", "r1"].map((id) => usuario(id));
    await criarNcAutomatica(args);
    expect(emails()).toEqual(["a1@exemplo.com.br", "g1@exemplo.com.br", "o1@exemplo.com.br", "r1@exemplo.com.br"]);
  });

  it("nunca vai a usuário de outro cliente, nem de conta cancelada", async () => {
    m.listMembrosObra.mockResolvedValue([
      { user_id: "g1", role: "gestor", email: "g1@exemplo.com.br", nome: "G1" },
      { user_id: "x1", role: "gestor", email: "x1@exemplo.com.br", nome: "X1" },
    ]);
    m.admin.responsaveis = ["x2", "c1"];
    m.admin.usuarios = [usuario("g1"), usuario("x1", "tenant-2"), usuario("x2", "tenant-2"), { ...usuario("c1"), cancelada_em: "2026-01-01" }];
    await criarNcAutomatica(args);
    expect(emails()).toEqual(["g1@exemplo.com.br"]);
  });
});

describe("criarNcAutomatica — NC que renasce", () => {
  it("NC aberta reaproveitada: não manda o aviso de NC aberta", async () => {
    m.createTarefa.mockResolvedValue({ ok: true, id: "t-1", reaproveitada: true });
    const r = await criarNcAutomatica(args);
    expect(r).toMatchObject({ ok: true, id: "t-1" });
    expect(m.notificar).not.toHaveBeenCalled();
  });

  it("cancelada com a mesma medida: não abre nada, não numera e não avisa", async () => {
    m.createTarefa.mockResolvedValue({
      ok: true,
      id: "t-0",
      ignorada: true,
      anterior: { id: "t-0", numero: "NC-2026-0003", etapa: "cancelada" },
    });
    const r = await criarNcAutomatica(args);
    expect(r).toMatchObject({ ok: true, id: "t-0", ignorada: true });
    expect(m.rpc).not.toHaveBeenCalled();
    expect(m.notificar).not.toHaveBeenCalled();
  });

  it("NC nova depois de encerrada: o aviso diz qual NC veio antes e como terminou", async () => {
    m.createTarefa.mockResolvedValue({
      ok: true,
      id: "t-2",
      anterior: { id: "t-0", numero: "NC-2026-0003", etapa: "encerrada" },
    });
    await criarNcAutomatica(args);
    expect(m.notificar).toHaveBeenCalledTimes(1);
    expect(m.notificar).toHaveBeenCalledWith(
      expect.objectContaining({ numero: "NC-2026-0010", anterior: { numero: "NC-2026-0003", situacao: "encerrada" } })
    );
  });

  it("NC nova sem anterior: o aviso não leva o campo anterior", async () => {
    m.createTarefa.mockResolvedValue({ ok: true, id: "t-3" });
    await criarNcAutomatica(args);
    expect(m.notificar.mock.calls[0][0].anterior).toBeUndefined();
  });
});
