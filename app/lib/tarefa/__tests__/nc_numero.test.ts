import { describe, it, expect, vi, beforeEach } from "vitest";

const USUARIOS = vi.hoisted(() => ({ g1: "g@x.com", g2: "g@exemplo.com.br", f1: "f@exemplo.com.br", a1: "a@exemplo.com.br" }) as Record<string, string>);
const m = vi.hoisted(() => ({
  rpc: vi.fn(),
  createTarefa: vi.fn(),
  listMembrosObra: vi.fn(),
  notificar: vi.fn(),
  from: vi.fn(),
}));

vi.mock("server-only", () => ({}));
// Leitura dos destinatários pela conexão do dono: devolve, do cliente da NC, os usuários pedidos (sem responsável atribuído).
vi.mock("@/lib/supabase-admin", () => ({
  createAdminClient: () => ({
    from: (tabela: string) => {
      let ids: string[] = [];
      const b: Record<string, unknown> = {};
      for (const op of ["select", "eq", "is"]) b[op] = () => b;
      b.in = (_c: string, v: string[]) => ((ids = v), b);
      b.then = (res: (v: unknown) => unknown) =>
        Promise.resolve({
          data: tabela === "tarefa_atribuicao" ? [] : ids.map((id) => ({ id, nome: id, email: USUARIOS[id] })),
          error: null,
        }).then(res);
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
  m.createTarefa.mockResolvedValue({ ok: true, id: "t-1" });
  m.listMembrosObra.mockResolvedValue([{ user_id: "g1", role: "gestor", email: "g@x.com", nome: "G" }]);
});

// T-214 B-03: o número nasce no banco (0114), na mesma transação que o grava.
describe("criarNcAutomatica — número da NC", () => {
  it("pede o número ao banco e avisa o gestor com o número gravado", async () => {
    m.rpc.mockResolvedValue({ data: "NC-2026-0008", error: null });

    const r = await criarNcAutomatica(args);

    expect(m.rpc).toHaveBeenCalledWith("atribuir_numero_nc", { p_tarefa: "t-1" });
    expect(m.from).not.toHaveBeenCalled();
    expect(r).toEqual({ ok: true, id: "t-1", numero: "NC-2026-0008" });
    expect(m.notificar).toHaveBeenCalledWith(expect.objectContaining({ numero: "NC-2026-0008" }));
  });

  it("campo: a NC automática nasce sem responsável e o aviso não vai a fiscal nem a apontador", async () => {
    m.rpc.mockResolvedValue({ data: "NC-2026-0009", error: null });
    m.listMembrosObra.mockResolvedValue([
      { user_id: "g2", role: "gestor", email: "g@exemplo.com.br", nome: "G" },
      { user_id: "f1", role: "fiscal_usina", email: "f@exemplo.com.br", nome: "F" },
      { user_id: "a1", role: "apontador", email: "a@exemplo.com.br", nome: "A" },
    ]);

    await criarNcAutomatica(args);

    expect(m.createTarefa).toHaveBeenCalledWith(
      expect.objectContaining({ values: expect.objectContaining({ responsaveis: [], apoios: [] }) })
    );
    expect(m.notificar.mock.calls.map((c) => c[0].email)).toEqual(["g@exemplo.com.br"]);
  });

  it("banco não numerou: o e-mail não inventa número", async () => {
    m.rpc.mockResolvedValue({ data: null, error: { message: "boom" } });

    const r = await criarNcAutomatica(args);

    expect(r).toEqual({ ok: true, id: "t-1", numero: null });
    expect(m.notificar).toHaveBeenCalledWith(expect.objectContaining({ numero: "sem número" }));
  });
});
