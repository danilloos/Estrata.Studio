import { beforeEach, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/logger", () => ({ logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn() } }));
vi.mock("@/lib/cep/series", () => ({ getCepKpi: async () => [] }));
vi.mock("@/lib/supabase-server", () => ({ createServerClient: async () => ({ rpc: m.rpc }) }));

import { getNcIndicadores } from "../queries";

beforeEach(() => m.rpc.mockReset());

it("pede os indicadores da obra e do mês", async () => {
  m.rpc.mockResolvedValue({ data: { abertas_mes: 2 }, error: null });
  expect(await getNcIndicadores("obra-1", "2026-12")).toEqual({ abertas_mes: 2 });
  expect(m.rpc).toHaveBeenCalledWith("nc_indicadores", { p_obra: "obra-1", p_mes: "2026-12-01" });
});

it("erro do banco: null, sem derrubar a tela", async () => {
  m.rpc.mockResolvedValue({ data: null, error: { message: "função não existe" } });
  expect(await getNcIndicadores("obra-1", "2026-12")).toBeNull();
});
