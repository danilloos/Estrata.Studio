import { beforeEach, describe, expect, it, vi } from "vitest";

type Resposta = { data: unknown; error: unknown };
const h = vi.hoisted(() => ({ respostas: {} as Record<string, Resposta>, medicoes: {} as Record<string, Resposta>, chamadas: [] as string[] }));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/logger", () => ({ logger: { warn: vi.fn() } }));
vi.mock("@/lib/auth", () => ({ requireUser: vi.fn() }));
vi.mock("@/lib/tenant", () => ({ resolveTenantId: vi.fn() }));
vi.mock("@/lib/supabase-server", () => ({
  createServerClient: async () => ({
    from: (tabela: string) => {
      h.chamadas.push(tabela);
      let conta = "";
      const c: Record<string, unknown> = {};
      for (const m of ["select", "order", "limit"]) c[m] = () => c;
      c.is = (coluna: string) => { h.chamadas.push(`${tabela}.${coluna} nulo`); return c; };
      c.eq = (coluna: string, valor: string) => { if (coluna === "conta_id") conta = valor; return c; };
      c.then = (ok: (r: Resposta) => void) => ok(tabela === "ligante_medicao" ? (h.medicoes[conta] ?? { data: [], error: null }) : (h.respostas[tabela] ?? { data: [], error: null }));
      return c;
    },
  }),
}));

import { listTanquesByUsina } from "../queries";

const tanque = (id: string, codigo: string) => ({ id, codigo, capacidade_m3: "50.00", ativo: true, densidade_estoque_kgm3: id === "t1" ? "1010.50" : null, ligante: { nome: "CAP 50/70", codigo: "CAP-50-70" } });

beforeEach(() => {
  h.chamadas.length = 0;
  h.medicoes = {};
  h.respostas = { tanque_ligante: { data: [tanque("t1", "TQ-01"), tanque("t2", "TQ-02")], error: null }, ligante_conta: { data: [{ id: "c1" }, { id: "c2" }], error: null } };
});

describe("listTanquesByUsina: o nível vem da última medição do tanque", () => {
  it("junta o volume da última medição válida; tanque que não foi medido fica sem medição", async () => {
    h.medicoes.c1 = { data: [{ medido_em: "2026-12-20T10:00:00Z", tanques: [{ tanque_id: "t1", volume_m3: 25, temperatura_c: 150, t: 24.4 }] }], error: null };
    expect(await listTanquesByUsina("u1")).toEqual([
      { tanque_id: "t1", codigo: "TQ-01", ligante_nome: "CAP 50/70", ligante_codigo: "CAP-50-70", capacidade_m3: 50, ativo: true, densidade20: 1010.5, medicao: { volumeM3: 25, em: "2026-12-20T10:00:00Z" } },
      { tanque_id: "t2", codigo: "TQ-02", ligante_nome: "CAP 50/70", ligante_codigo: "CAP-50-70", capacidade_m3: 50, ativo: true, densidade20: null, medicao: null },
    ]);
    expect(h.chamadas).toContain("ligante_medicao.anulada_em nulo");
    expect(h.chamadas).not.toContain("vw_estoque_tanque_saldo");
  });

  it("falha ao ler a medição não vira 'sem medição'", async () => {
    h.medicoes.c1 = { data: null, error: { code: "XX000" } };
    expect((await listTanquesByUsina("u1"))!.map((t) => t.medicao)).toEqual(["indisponivel", "indisponivel"]);
  });

  it("erro na lista de tanques devolve nulo: não vira 'nenhum tanque'", async () => {
    h.respostas.tanque_ligante = { data: null, error: { message: "boom" } };
    expect(await listTanquesByUsina("u1")).toBeNull();
  });
});
