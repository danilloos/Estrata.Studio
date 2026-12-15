import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * Segunda rodada (campo): a lista `/lotes` e o detalhe `/lotes/[id]` ficam atrás de UMA guarda, no layout da rota.
 * Quem vê relatórios (gestor, operador, leitor, administrador) ou o fiscal da usina passa; o apontador volta à tela
 * inicial com o aviso. As funções são as de sempre; nenhuma lista de papéis aqui.
 */
const h = vi.hoisted(() => ({
  podeVerRelatorios: vi.fn<(obra?: string | null) => Promise<boolean>>(),
  podeFiscalizarUsina: vi.fn<(obra?: string | null) => Promise<boolean>>(),
}));

vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`REDIRECT:${url}`);
  },
}));
vi.mock("@/lib/auth", () => ({
  requireActiveObra: async () => "obra-1",
  podeVerRelatorios: h.podeVerRelatorios,
  podeFiscalizarUsina: h.podeFiscalizarUsina,
}));

import LotesLayout from "../layout";

beforeEach(() => {
  h.podeVerRelatorios.mockReset().mockResolvedValue(false);
  h.podeFiscalizarUsina.mockReset().mockResolvedValue(false);
});

describe("/lotes (layout): quem abre a lista e o detalhe", () => {
  it("apontador (nem relatórios nem fiscal da usina): volta para a tela inicial com o aviso", async () => {
    await expect(LotesLayout({ children: "filho" })).rejects.toThrow("REDIRECT:/home?aviso=sem-acesso-tela");
    expect(h.podeVerRelatorios).toHaveBeenCalledWith("obra-1");
    expect(h.podeFiscalizarUsina).toHaveBeenCalledWith("obra-1");
  });

  it("quem vê relatórios passa, sem perguntar se é fiscal", async () => {
    h.podeVerRelatorios.mockResolvedValue(true);
    const el = await LotesLayout({ children: "filho" });
    expect(el).toBeTruthy();
    expect(h.podeFiscalizarUsina).not.toHaveBeenCalled();
  });

  it("fiscal da usina (sem relatórios) passa", async () => {
    h.podeFiscalizarUsina.mockResolvedValue(true);
    const el = await LotesLayout({ children: "filho" });
    expect(el).toBeTruthy();
  });
});
