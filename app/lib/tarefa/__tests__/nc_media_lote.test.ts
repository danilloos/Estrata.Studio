import { describe, it, expect, vi, beforeEach } from "vitest";

const m = vi.hoisted(() => ({
  rpc: vi.fn(),
  createTarefa: vi.fn(),
  listMembrosObra: vi.fn(),
  from: vi.fn(),
  abertas: [] as unknown[],
  update: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/logger", () => ({ logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn() } }));
vi.mock("@/lib/supabase-server", () => ({
  createServerClient: async () => ({ rpc: m.rpc, from: m.from }),
}));
vi.mock("@/lib/tenant", () => ({ resolveTenantId: async () => "tenant-1" }));
vi.mock("@/lib/notifications/templates", () => ({ notificarNcAberta: vi.fn() }));
vi.mock("../queries", () => ({ createTarefa: m.createTarefa, listMembrosObra: m.listMembrosObra }));

import { abrirNcMediaLote } from "../nc/queries";
import { referenciaNcMediaLote, tituloNcMediaLote } from "../nc/status";

const leitura = () => {
  const b: Record<string, unknown> = {};
  for (const k of ["select", "eq", "is", "not"]) b[k] = () => b;
  b.then = (res: (v: unknown) => void) => res({ data: m.abertas, error: null });
  return b;
};

const args = {
  obraId: "obra-1",
  criadoPor: "user-1",
  loteId: "lote-1",
  ticket: "045820",
  parametro: "teor" as const,
  detalhe: "Fora do critério: |0,30 p.p.| > 0,20 p.p. (4 fichas)",
};

beforeEach(() => {
  vi.clearAllMocks();
  m.abertas = [];
  m.createTarefa.mockResolvedValue({ ok: true, id: "t-1" });
  m.rpc.mockResolvedValue({ data: "NC-2026-0001", error: null });
  m.update.mockReturnValue({
    eq: () => ({ select: () => ({ maybeSingle: async () => ({ data: { tarefa_id: "t-1" }, error: null }) }) }),
  });
  m.from.mockImplementation((t: string) => (t === "tarefa" ? leitura() : { update: m.update }));
});

describe("abrirNcMediaLote (DECISÃO-65)", () => {
  it("cria a NC ligada ao lote (href) e ao parâmetro (referência), sem e-mail", async () => {
    const r = await abrirNcMediaLote(args);
    expect(r).toEqual({ ok: true, id: "t-1", jaExistia: false });
    expect(m.createTarefa).toHaveBeenCalledWith(
      expect.objectContaining({
        obraId: "obra-1",
        origem: { tipo: "nc", href: "/lotes/lote-1" },
        values: expect.objectContaining({ descricao: expect.stringContaining("teor") }),
      })
    );
    expect(m.update).toHaveBeenCalledWith(
      expect.objectContaining({ origem_nc: "ensaio", referencia: referenciaNcMediaLote("045820", "teor") })
    );
    expect(m.listMembrosObra).not.toHaveBeenCalled();
  });

  it("não duplica: NC não encerrada do mesmo lote e parâmetro devolve a existente", async () => {
    m.abertas = [{ id: "t-9", tarefa_nc: { referencia: referenciaNcMediaLote("045820", "teor") } }];
    const r = await abrirNcMediaLote(args);
    expect(r).toEqual({ ok: true, id: "t-9", jaExistia: true });
    expect(m.createTarefa).not.toHaveBeenCalled();
  });

  it("achada só pelo título: repara referência/origem antes de devolver jaExistia; reparo falha → erro", async () => {
    const titulo = tituloNcMediaLote("045820", "teor");
    m.abertas = [{ id: "t-1", titulo, tarefa_nc: { referencia: null } }];
    const r = await abrirNcMediaLote(args);
    expect(r).toEqual({ ok: true, id: "t-1", jaExistia: true });
    expect(m.update).toHaveBeenCalledWith({ origem_nc: "ensaio", referencia: referenciaNcMediaLote("045820", "teor") });

    m.update.mockReturnValueOnce({
      eq: () => ({ select: () => ({ maybeSingle: async () => ({ data: null, error: { message: "boom" } }) }) }),
    });
    const r2 = await abrirNcMediaLote(args);
    expect(r2.ok).toBe(false);
  });

  it("achada pela referência: não regrava", async () => {
    m.abertas = [{ id: "t-9", titulo: "renomeada", tarefa_nc: { referencia: referenciaNcMediaLote("045820", "teor") } }];
    await abrirNcMediaLote(args);
    expect(m.update).not.toHaveBeenCalled();
  });

  it("salvarCamposNc falha: o segundo clique acha a NC pelo título e não duplica", async () => {
    m.update.mockReturnValueOnce({
      eq: () => ({ select: () => ({ maybeSingle: async () => ({ data: null, error: { message: "boom" } }) }) }),
    });
    const r1 = await abrirNcMediaLote(args);
    expect(r1.ok).toBe(false);
    const titulo = m.createTarefa.mock.calls[0][0].values.titulo;
    expect(titulo).toBe(tituloNcMediaLote("045820", "teor"));

    // a NC criada ficou sem referência; só o título nasceu junto
    m.abertas = [{ id: "t-1", titulo, tarefa_nc: { referencia: null } }];
    const r2 = await abrirNcMediaLote(args);
    expect(r2).toEqual({ ok: true, id: "t-1", jaExistia: true });
    expect(m.createTarefa).toHaveBeenCalledTimes(1);
  });

  it("NC aberta de outro parâmetro do mesmo lote não bloqueia", async () => {
    m.abertas = [{ id: "t-9", tarefa_nc: [{ referencia: referenciaNcMediaLote("045820", "espessura") }] }];
    const r = await abrirNcMediaLote(args);
    expect(r).toMatchObject({ ok: true, id: "t-1", jaExistia: false });
  });
});
