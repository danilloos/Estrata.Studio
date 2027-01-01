/** A raiz escolhe a tela de entrada pelo papel na obra ativa; leitura que falha cai na Visão geral. */
import { describe, it, expect, vi, beforeEach } from "vitest";

const h = vi.hoisted(() => ({ obras: vi.fn(), ativa: vi.fn(), redirect: vi.fn() }));
vi.mock("@/lib/auth", () => ({ listAccessibleObras: h.obras, getActiveObraId: h.ativa }));
vi.mock("next/navigation", () => ({ redirect: h.redirect }));

import RootPage from "../page";

describe("página raiz", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    h.ativa.mockResolvedValue("o2");
  });

  it.each([
    ["apontador", "/descarga"],
    ["fiscal_usina", "/saidas"],
    ["gestor", "/home"],
  ])("%s → %s, pelo papel na obra ativa", async (role, destino) => {
    h.obras.mockResolvedValue([{ id: "o1", role: "operador" }, { id: "o2", role }]);
    await RootPage();
    expect(h.redirect).toHaveBeenCalledWith(destino);
  });

  it("sem sessão ou com a leitura falhando → /home", async () => {
    h.obras.mockResolvedValue(null);
    await RootPage();
    h.obras.mockRejectedValue(new Error("banco fora"));
    await RootPage();
    expect(h.redirect.mock.calls).toEqual([["/home"], ["/home"]]);
  });
});
