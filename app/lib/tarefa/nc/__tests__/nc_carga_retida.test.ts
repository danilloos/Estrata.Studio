import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * T-250 4a-b (DECISÃO-80): a NC da carga retida avisa por e-mail os gestores da obra de
 * destino e os administradores do cliente, pelo MESMO template da NC automática da ficha
 * (`notificarNcAberta`). Leitura dos destinatários pela conexão do dono: o fiscal da usina
 * pode não ser membro da obra de destino. Falha no envio só loga.
 */
const h = vi.hoisted(() => ({ notificar: vi.fn(), warn: vi.fn(), tabelas: {} as Record<string, unknown[]> }));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/logger", () => ({ logger: { warn: h.warn, error: vi.fn(), info: vi.fn() } }));
vi.mock("@/lib/notifications/templates", () => ({ notificarNcAberta: h.notificar }));
vi.mock("@/lib/supabase-server", () => ({ createServerClient: async () => ({}) }));
vi.mock("@/lib/tenant", () => ({ resolveTenantId: async () => "t1" }));
vi.mock("@/lib/supabase-admin", () => ({
  createAdminClient: () => ({
    from: (t: string) => {
      const filtros: [string, unknown][] = [];
      const b: Record<string, unknown> = {};
      for (const op of ["select", "eq", "in"]) b[op] = (c?: string, v?: unknown) => (op !== "select" && filtros.push([c!, v]), b);
      const linhas = () => (h.tabelas[t] ?? []).filter((r) => filtros.every(([c, v]) => {
        const x = (r as Record<string, unknown>)[c];
        return Array.isArray(v) ? v.includes(x) : x === v;
      }));
      b.maybeSingle = async () => ({ data: linhas()[0] ?? null, error: null });
      b.then = (res: (v: unknown) => unknown) => Promise.resolve({ data: linhas(), error: null }).then(res);
      return b;
    },
  }),
}));

import { notificarNcCargaRetida } from "../queries";

beforeEach(() => {
  vi.clearAllMocks();
  h.notificar.mockResolvedValue(undefined);
  h.tabelas = {
    tarefa: [{ id: "nc1", origem_tipo: "nc", tenant_id: "t1", obra_id: "o1", titulo: "Carga X retida", descricao: "fora da faixa" }],
    obra: [{ id: "o1", projeto_id: "p1" }],
    projeto_membership: [
      { projeto_id: "p1", user_id: "g1", role: "gestor" },
      { projeto_id: "p1", user_id: "f1", role: "fiscal_usina" },
    ],
    app_user: [
      { id: "g1", tenant_id: "t1", nome: "Gestor", email: "g@x", is_tenant_admin: false },
      { id: "f1", tenant_id: "t1", nome: "Fiscal", email: "f@x", is_tenant_admin: false },
      { id: "a1", tenant_id: "t1", nome: "Admin", email: "a@x", is_tenant_admin: true },
      { id: "a2", tenant_id: "t2", nome: "Admin outro", email: "z@x", is_tenant_admin: true },
    ],
  };
});

describe("notificarNcCargaRetida", () => {
  it("envia aos gestores da obra de destino e aos admins do cliente (sem repetir, sem fiscal, sem outro cliente)", async () => {
    await notificarNcCargaRetida({ ncId: "nc1", numero: "NC-2026-0003" });
    const emails = h.notificar.mock.calls.map((c) => c[0].email).sort();
    expect(emails).toEqual(["a@x", "g@x"]);
    expect(h.notificar.mock.calls[0][0]).toMatchObject({ numero: "NC-2026-0003", titulo: "Carga X retida", tarefaId: "nc1" });
  });

  it("falha no envio só loga (não lança)", async () => {
    h.notificar.mockRejectedValue(new Error("resend fora"));
    await expect(notificarNcCargaRetida({ ncId: "nc1", numero: "NC-1" })).resolves.toBeUndefined();
    await vi.waitFor(() => expect(h.warn).toHaveBeenCalled());
  });

  it("NC não encontrada: loga e não envia", async () => {
    await notificarNcCargaRetida({ ncId: "outra", numero: "NC-1" });
    expect(h.notificar).not.toHaveBeenCalled();
    expect(h.warn).toHaveBeenCalled();
  });
});
