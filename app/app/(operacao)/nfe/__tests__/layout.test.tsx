/** Guarda de `/nfe` (lista e detalhe): a nota traz preço e PDF; só entra quem vê relatórios (0248). */
import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ podeVerRelatorios: vi.fn<(obra?: string | null) => Promise<boolean>>() }));
vi.mock("next/navigation", () => ({
  redirect: (url: string) => { throw new Error(`REDIRECT:${url}`); },
}));
vi.mock("@/lib/auth", () => ({ requireActiveObra: async () => "obra-1", podeVerRelatorios: h.podeVerRelatorios }));

import NfeLayout from "../layout";

describe("/nfe", () => {
  beforeEach(() => h.podeVerRelatorios.mockReset());

  it("fiscal da usina e apontador voltam à tela inicial com o aviso", async () => {
    h.podeVerRelatorios.mockResolvedValue(false);
    await expect(NfeLayout({ children: "tela" })).rejects.toThrow("REDIRECT:/home?aviso=sem-acesso-tela");
    expect(h.podeVerRelatorios).toHaveBeenCalledWith("obra-1");
  });

  it("quem vê relatórios entra", async () => {
    h.podeVerRelatorios.mockResolvedValue(true);
    expect(await NfeLayout({ children: "tela" })).toBe("tela");
  });
});
