import { describe, it, expect, vi, beforeEach } from "vitest";

/** Cada função de permissão dos cadastros chama a mesma função que a política de gravação do banco usa. */
const rpcMock = vi.fn();
vi.mock("@/lib/supabase-server", () => ({ createServerClient: async () => ({ rpc: rpcMock }) }));
vi.mock("next/headers", () => ({ cookies: () => ({ get: () => undefined, set: () => {}, delete: () => {} }) }));
vi.mock("next/navigation", () => ({ redirect: vi.fn() }));

import { podeGerirEquipamento, podeGerirJazida, podeGerirLaboratorio } from "../auth";

describe.each([
  ["equipamento", podeGerirEquipamento, "fn_equipamento_gestor"],
  ["laboratório", podeGerirLaboratorio, "fn_laboratorio_gestor"],
  ["jazida", podeGerirJazida, "is_tenant_admin"],
] as const)("quem cadastra %s", (_nome, pode, rpc) => {
  beforeEach(() => vi.clearAllMocks());

  it("segue a resposta do banco e nega em erro", async () => {
    rpcMock.mockResolvedValue({ data: true, error: null });
    expect(await pode()).toBe(true);
    expect(rpcMock).toHaveBeenCalledWith(rpc);
    rpcMock.mockResolvedValue({ data: false, error: null });
    expect(await pode()).toBe(false);
    rpcMock.mockResolvedValue({ data: true, error: { message: "boom" } });
    expect(await pode()).toBe(false);
  });
});
