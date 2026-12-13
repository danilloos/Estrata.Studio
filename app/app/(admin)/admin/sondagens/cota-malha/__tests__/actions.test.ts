import { describe, it, expect, vi, beforeEach } from "vitest";

const m = vi.hoisted(() => ({
  ctx: { userId: "u", tenantId: "t", isTenantAdmin: true, isPlatformAdmin: false } as unknown,
  visivel: true,
  analisar: vi.fn(),
  importar: vi.fn(),
  recalcular: vi.fn(),
}));
vi.mock("@/lib/auth", async (orig) => ({
  ...(await orig<typeof import("@/lib/auth")>()),
  autorizar: () => Promise.resolve(m.ctx),
}));
vi.mock("@/lib/sondagem/unidades_admin", () => ({ concessaoVisivel: () => Promise.resolve(m.visivel) }));
vi.mock("@/lib/sondagem/cota_malha", () => ({ analisarCota: m.analisar, importarCota: m.importar, recalcularCotas: m.recalcular }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/supabase-server", () => ({ createServerClient: vi.fn() }));

import { analisarCotaAction, importarCotaAction, recalcularCotasAction } from "../actions";

const P = "33333333-3333-3333-3333-333333333333";
function fd(over: Record<string, unknown> = {}) {
  const f = new FormData();
  const base: Record<string, unknown> = {
    projetoId: P,
    fonte: "mdt_anadem",
    fonteRef: "ANADEM v1",
    arquivo: new File(["rodovia;km;cota\n"], "cotas.csv", { type: "text/csv" }),
    ...over,
  };
  for (const [k, v] of Object.entries(base)) if (v !== undefined) f.set(k, v as string | File);
  return f;
}

beforeEach(() => {
  m.ctx = { userId: "u", tenantId: "t", isTenantAdmin: true, isPlatformAdmin: false };
  m.visivel = true;
  m.analisar.mockReset().mockResolvedValue({ ok: true, relatorio: {} });
  m.importar.mockReset().mockResolvedValue({ ok: true, resultado: {} });
  m.recalcular.mockReset().mockResolvedValue({ ok: true, furosAtualizados: 2 });
});

describe("actions da importação de cota", () => {
  it("nega quem não é admin e concessão invisível, sem ler o arquivo", async () => {
    m.ctx = { userId: "u", tenantId: "t", isTenantAdmin: false, isPlatformAdmin: false };
    expect((await analisarCotaAction(fd())).ok).toBe(false);
    m.ctx = { userId: "u", tenantId: "t", isTenantAdmin: true, isPlatformAdmin: false };
    m.visivel = false;
    expect((await importarCotaAction(fd())).ok).toBe(false);
    expect(m.analisar).not.toHaveBeenCalled();
    expect(m.importar).not.toHaveBeenCalled();
  });

  it("valida fonte, projeto, extensão e arquivo", async () => {
    expect((await analisarCotaAction(fd({ fonte: "outra" }))).ok).toBe(false);
    expect((await analisarCotaAction(fd({ projetoId: "x" }))).ok).toBe(false);
    expect((await analisarCotaAction(fd({ arquivo: new File(["x"], "c.xlsx") }))).ok).toBe(false);
    expect((await analisarCotaAction(fd({ arquivo: undefined }))).ok).toBe(false);
    expect(m.analisar).not.toHaveBeenCalled();
  });

  it("a confirmação reenvia o arquivo ao servidor (tenant do contexto, não do formulário)", async () => {
    const r = await importarCotaAction(fd({ tenantId: "forjado" }));
    expect(r.ok).toBe(true);
    const args = m.importar.mock.calls[0];
    expect(args.slice(0, 4)).toEqual([P, "t", "mdt_anadem", "ANADEM v1"]);
    expect(args[4]).toBeInstanceOf(Uint8Array);
  });
});

describe("recalcularCotasAction (nova tentativa sem reenviar o arquivo)", () => {
  it("nega não-admin, projeto inválido e concessão invisível sem chamar a função", async () => {
    m.ctx = { userId: "u", tenantId: "t", isTenantAdmin: false, isPlatformAdmin: false };
    expect((await recalcularCotasAction(P)).ok).toBe(false);
    m.ctx = { userId: "u", tenantId: "t", isTenantAdmin: true, isPlatformAdmin: false };
    expect((await recalcularCotasAction("x")).ok).toBe(false);
    m.visivel = false;
    expect((await recalcularCotasAction(P)).ok).toBe(false);
    expect(m.recalcular).not.toHaveBeenCalled();
  });
  it("admin com concessão visível chama a função uma vez", async () => {
    expect(await recalcularCotasAction(P)).toEqual({ ok: true, furosAtualizados: 2 });
    expect(m.recalcular).toHaveBeenCalledTimes(1);
    expect(m.recalcular).toHaveBeenCalledWith(P);
  });
});
