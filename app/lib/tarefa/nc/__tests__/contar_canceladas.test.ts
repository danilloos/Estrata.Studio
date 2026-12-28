import { describe, it, expect, vi, beforeEach } from "vitest";

const m = vi.hoisted(() => ({ filtros: [] as [string, unknown][], resultado: { count: 0, error: null as unknown } }));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/logger", () => ({ logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn() } }));
vi.mock("@/lib/supabase-admin", () => ({ createAdminClient: vi.fn() }));
vi.mock("@/lib/tenant", () => ({ resolveTenantId: async () => "t" }));
vi.mock("@/lib/notifications/templates", () => ({ notificarNcAberta: vi.fn() }));
vi.mock("../../queries", () => ({ createTarefa: vi.fn(), listMembrosObra: vi.fn() }));

function chain(): Record<string, unknown> {
  const c: Record<string, unknown> = {};
  c.select = () => c;
  c.eq = (col: string, v: unknown) => (m.filtros.push([col, v]), c);
  c.gte = (col: string, v: unknown) => (m.filtros.push([`${col}>=`, v]), c);
  c.is = (col: string, v: unknown) => (m.filtros.push([col, v]), c);
  c.then = (res: (v: unknown) => unknown) => Promise.resolve(m.resultado).then(res);
  return c;
}
vi.mock("@/lib/supabase-server", () => ({ createServerClient: async () => ({ from: () => chain() }) }));

import { contarNcsCanceladas } from "../queries";

beforeEach(() => {
  m.filtros = [];
  m.resultado = { count: 0, error: null };
});

describe("contarNcsCanceladas", () => {
  it("conta as canceladas da obra, sem as excluídas", async () => {
    m.resultado = { count: 3, error: null };
    expect(await contarNcsCanceladas({ obraId: "obra-1" })).toBe(3);
    expect(m.filtros).toEqual([
      ["origem_tipo", "nc"],
      ["etapa_nc", "cancelada"],
      ["excluido_em", null],
      ["obra_id", "obra-1"],
    ]);
  });

  it("obra null: conta todas as obras que o usuário enxerga (sem filtro de obra)", async () => {
    m.resultado = { count: 5, error: null };
    expect(await contarNcsCanceladas({ obraId: null })).toBe(5);
    expect(m.filtros.some(([c]) => c === "obra_id")).toBe(false);
  });

  it("com início de período, conta só as canceladas a partir dele (data do cancelamento, não da abertura)", async () => {
    m.resultado = { count: 2, error: null };
    expect(await contarNcsCanceladas({ obraId: null, desde: "2026-12-01T00:00:00-03:00" })).toBe(2);
    expect(m.filtros).toContainEqual(["nc.cancelado_em>=", "2026-12-01T00:00:00-03:00"]);
  });

  it("erro na leitura: devolve 0 sem quebrar a tela", async () => {
    m.resultado = { count: 0, error: { message: "boom" } };
    expect(await contarNcsCanceladas({ obraId: "obra-1" })).toBe(0);
  });
});
