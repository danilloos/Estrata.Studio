import { beforeEach, describe, expect, it, vi } from "vitest";

type Linha = Record<string, unknown>;
const h = vi.hoisted(() => ({
  tabelas: {} as Record<string, Record<string, unknown>[]>,
  enviar: vi.fn(async (_e: { to: string; subject: string }) => undefined),
}));

vi.mock("@/lib/supabase-admin", () => ({
  createAdminClient: () => ({
    from(t: string) {
      const filtros: ((r: Linha) => boolean)[] = [];
      const linhas = () => (h.tabelas[t] ?? []).filter((r) => filtros.every((f) => f(r)));
      const b: Record<string, unknown> = {};
      // Como o construtor de verdade (`lib/db/sql-builder`): só nome de coluna, sem tabela ligada.
      b.select = (cols: string) => {
        if (!cols.split(",").every((c) => /^[a-z_][a-z0-9_]*$/.test(c.trim()))) throw new Error(`identificador não suportado: ${cols}`);
        return b;
      };
      b.eq = (c: string, v: unknown) => (filtros.push((r) => r[c] === v), b);
      b.maybeSingle = async () => ({ data: linhas()[0] ?? null, error: null });
      b.then = (res: (v: unknown) => unknown) => Promise.resolve({ data: linhas(), error: null }).then(res);
      return b;
    },
  }),
}));
vi.mock("@/lib/notifications/enviar", async (original) => ({ ...(await original<object>()), sendSystemEmail: h.enviar }));
vi.mock("@/lib/notifications/marca", () => ({ marcaDoCliente: async () => null, marcaDoDestinatario: async () => null }));

import { notificarPendenciaConferencia } from "../avisos";

beforeEach(() => {
  h.enviar.mockClear();
  h.tabelas = {
    saida_carga: [{
      id: "s1", tenant_id: "t1", usina_id: "u1", codigo: "SC-1", placa: "ABC1D23", conferencia_motivos: [], criado_por: "f1", lote_id: "l1", obra_id: "o1",
    }],
    obra: [{ id: "o1", projeto_id: "p1" }],
    projeto_membership: [
      { projeto_id: "p1", user_id: "g1", role: "gestor" },
      { projeto_id: "p2", user_id: "g2", role: "gestor" },
    ],
    app_user: [
      { id: "f1", tenant_id: "t1", nome: "Fiscal", email: "f1@x", is_tenant_admin: false },
      { id: "g1", tenant_id: "t1", nome: "Gestor da obra", email: "g1@x", is_tenant_admin: false },
      { id: "g2", tenant_id: "t1", nome: "Gestor de outra", email: "g2@x", is_tenant_admin: false },
      { id: "a1", tenant_id: "t1", nome: "Admin", email: "a1@x", is_tenant_admin: true },
    ],
  };
});

describe("notificarPendenciaConferencia (DECISÃO-83)", () => {
  it("avisa o fiscal da saída, o gestor da obra de destino e o administrador; não avisa gestor de outra obra", async () => {
    await notificarPendenciaConferencia("s1");
    expect(h.enviar.mock.calls.map(([e]) => e.to).sort()).toEqual(["a1@x", "f1@x", "g1@x"]);
  });
});
