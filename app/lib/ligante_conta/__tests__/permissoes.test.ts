import { describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  gerir: vi.fn(),
  marcar: vi.fn(),
  receber: vi.fn(),
}));
vi.mock("@/lib/auth", () => ({ podeGerirLigante: h.gerir, podeMarcarLigante: h.marcar, podeReceberLigante: h.receber }));

import { permissoesPorUsina } from "../permissoes";

describe("permissoesPorUsina", () => {
  it("pergunta uma vez por usina, com as mesmas funções das actions", async () => {
    h.gerir.mockImplementation(async (u: string) => u === "u1");
    h.marcar.mockImplementation(async (u: string) => u !== "u3");
    h.receber.mockResolvedValue(true);
    const r = await permissoesPorUsina(["u1", "u2", "u1", "u3"]);
    expect(r).toEqual({
      u1: { gerir: true, marcar: true, receber: true },
      u2: { gerir: false, marcar: true, receber: true },
      u3: { gerir: false, marcar: false, receber: true },
    });
    expect(h.gerir).toHaveBeenCalledTimes(3);
  });

  it("sem usina, nada a perguntar", async () => {
    h.gerir.mockClear();
    expect(await permissoesPorUsina([])).toEqual({});
    expect(h.gerir).not.toHaveBeenCalled();
  });
});
