import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  contas: { data: [] as unknown[] | null, error: null as unknown },
  rpc: vi.fn(),
  warn: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/logger", () => ({ logger: { warn: h.warn, error: vi.fn() } }));
vi.mock("@/lib/supabase-server", () => ({
  createServerClient: async () => ({
    rpc: h.rpc,
    from: () => {
      const c: Record<string, unknown> = {};
      for (const m of ["select", "order", "limit"]) c[m] = () => c;
      c.range = async (de: number) => (h.contas.error ? h.contas : { data: de === 0 ? h.contas.data : [], error: null });
      return c;
    },
  }),
}));

import { lerContasResumo } from "../resumo";

beforeEach(() => {
  vi.clearAllMocks();
  h.contas = {
    data: [
      { id: "a", usina_id: "u1", minimo_t: "40", ligante: { nome: "RR-2C" } },
      { id: "b", usina_id: "u1", minimo_t: null, ligante: { nome: "CAP 50/70" } },
      { id: "c", usina_id: "u2", minimo_t: null, ligante: { nome: "CAP 50/70" } },
    ],
    error: null,
  };
  h.rpc.mockResolvedValue({ data: [{ conta_id: "a", saldo_t: "12.5" }, { conta_id: "b", saldo_t: "-2" }, { conta_id: "c", saldo_t: null }], error: null });
});

describe("lerContasResumo: uma linha por conta, com saldo e situação", () => {
  it("junta o saldo do banco com o mínimo, em ordem do nome do ligante", async () => {
    expect(await lerContasResumo()).toEqual([
      { id: "b", usinaId: "u1", liganteNome: "CAP 50/70", saldoT: -2, situacao: "divergencia" },
      { id: "c", usinaId: "u2", liganteNome: "CAP 50/70", saldoT: null, situacao: "nao_aberta" },
      { id: "a", usinaId: "u1", liganteNome: "RR-2C", saldoT: 12.5, situacao: "saldo_baixo" },
    ]);
    expect(h.rpc).toHaveBeenCalledWith("ligante_contas");
  });

  it("com escolha de usinas, só elas voltam; sem nenhuma, o saldo nem é calculado", async () => {
    expect((await lerContasResumo(async (us) => us.filter((u) => u === "u2")))?.map((c) => c.id)).toEqual(["c"]);
    h.rpc.mockClear();
    expect(await lerContasResumo(async () => [])).toEqual([]);
    expect(h.rpc).not.toHaveBeenCalled();
  });

  it("falha de leitura devolve nulo, nunca lista vazia; banco antigo não registra", async () => {
    h.rpc.mockResolvedValue({ data: null, error: { code: "XX000" } });
    expect(await lerContasResumo()).toBeNull();
    expect(h.warn).toHaveBeenCalledTimes(1);
    h.contas = { data: null, error: { code: "42P01" } };
    expect(await lerContasResumo()).toBeNull();
    expect(h.warn).toHaveBeenCalledTimes(1);
  });
});
