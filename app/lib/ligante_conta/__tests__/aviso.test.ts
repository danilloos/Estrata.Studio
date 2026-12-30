import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  contas: { data: [] as unknown[] | null, error: null as unknown },
  rpc: vi.fn(),
  podeGerir: vi.fn<(usina: string) => Promise<boolean>>(),
  podeGerirObra: vi.fn<() => Promise<boolean>>(),
  warn: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/logger", () => ({ logger: { warn: h.warn, error: vi.fn() } }));
vi.mock("@/lib/auth", () => ({ podeGerirLigante: h.podeGerir, podeGerirUsina: h.podeGerirObra }));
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

import { contasComAviso } from "../aviso";
import { textoAvisoSaldo } from "../status";

const conta = (id: string, usina_id: string, minimo_t: string | null) => ({ id, usina_id, minimo_t });
const saldo = (conta_id: string, saldo_t: string | null) => ({ conta_id, saldo_t });

beforeEach(() => {
  vi.clearAllMocks();
  h.contas = { data: [], error: null };
  h.podeGerir.mockResolvedValue(true);
  h.podeGerirObra.mockResolvedValue(true);
  h.rpc.mockResolvedValue({ data: [], error: null });
});

describe("contasComAviso: o que a página inicial do gestor conta", () => {
  it("conta saldo abaixo do mínimo e saldo negativo; em dia, sem mínimo e conta não aberta não entram", async () => {
    h.contas.data = [conta("a", "u1", "40"), conta("b", "u1", "40"), conta("c", "u2", null), conta("d", "u2", "10"), conta("e", "u2", null), conta("f", "u2", "10")];
    h.rpc.mockResolvedValue({ data: [saldo("a", "39.9"), saldo("b", "40"), saldo("c", "-2"), saldo("d", "-1"), saldo("e", "0"), saldo("f", null)], error: null });
    expect(await contasComAviso()).toEqual({ saldoBaixo: 1, divergencia: 2 });
    expect(h.rpc).toHaveBeenCalledWith("ligante_contas");
    expect(h.podeGerir).toHaveBeenCalledTimes(2);
  });

  it("só entram as contas das usinas que a sessão gere", async () => {
    h.contas.data = [conta("a", "u1", "40"), conta("b", "u2", "40")];
    h.podeGerir.mockImplementation(async (u) => u === "u2");
    h.rpc.mockResolvedValue({ data: [saldo("a", "-5"), saldo("b", "1")], error: null });
    expect(await contasComAviso()).toEqual({ saldoBaixo: 1, divergencia: 0 });
  });

  it("sem conta, ou sem gerir nenhuma usina, o saldo nem é calculado", async () => {
    expect(await contasComAviso()).toBeNull();
    expect(h.podeGerir).not.toHaveBeenCalled();
    h.contas.data = [conta("a", "u1", "40")];
    h.podeGerir.mockResolvedValue(false);
    expect(await contasComAviso()).toBeNull();
    expect(h.rpc).not.toHaveBeenCalled();
  });

  it("tudo em dia: nada a avisar", async () => {
    h.contas.data = [conta("a", "u1", "40")];
    h.rpc.mockResolvedValue({ data: [saldo("a", "80")], error: null });
    expect(await contasComAviso()).toBeNull();
  });

  it("erro de leitura não derruba a página inicial: o gestor é avisado, quem não gere não vê nada", async () => {
    h.contas = { data: null, error: { code: "XX000" } };
    expect(await contasComAviso()).toBe("indisponivel");
    h.contas = { data: [conta("a", "u1", "40")], error: null };
    h.rpc.mockResolvedValue({ data: null, error: { code: "XX000" } });
    expect(await contasComAviso()).toBe("indisponivel");
    expect(h.warn).toHaveBeenCalledTimes(2);
    h.podeGerirObra.mockResolvedValue(false);
    expect(await contasComAviso()).toBeNull();
  });
});

describe("textoAvisoSaldo", () => {
  it("junta as duas situações em uma frase, com singular e plural", () => {
    expect(textoAvisoSaldo({ saldoBaixo: 2, divergencia: 1 })).toBe("2 contas de ligante com saldo baixo e 1 com divergência.");
    expect(textoAvisoSaldo({ saldoBaixo: 1, divergencia: 0 })).toBe("1 conta de ligante com saldo baixo.");
    expect(textoAvisoSaldo({ saldoBaixo: 0, divergencia: 3 })).toBe("3 contas de ligante com divergência.");
  });
});
