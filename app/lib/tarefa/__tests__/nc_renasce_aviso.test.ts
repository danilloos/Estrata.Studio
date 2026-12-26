import { describe, it, expect, vi, beforeEach } from "vitest";

const m = vi.hoisted(() => ({
  rpc: vi.fn(),
  createTarefa: vi.fn(),
  listMembrosObra: vi.fn(),
  notificar: vi.fn(),
  from: vi.fn(),
}));

vi.mock("server-only", () => ({}));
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
  m.listMembrosObra.mockResolvedValue([{ role: "gestor", email: "g@exemplo.com.br", nome: "G" }]);
  m.rpc.mockResolvedValue({ data: "NC-2026-0010", error: null });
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
