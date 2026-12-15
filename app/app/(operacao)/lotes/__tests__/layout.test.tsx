import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * Segunda rodada (campo): a lista `/lotes` e o detalhe `/lotes/[id]` ficam atrás de UMA guarda, no layout da rota.
 * Quem vê relatórios (gestor, operador, leitor, administrador) ou o fiscal da usina passa; o apontador volta à tela
 * inicial com o aviso. As funções são as de sempre; nenhuma lista de papéis aqui.
 */
const h = vi.hoisted(() => ({
  podeVerLotes: vi.fn<(obra?: string | null) => Promise<boolean>>(),
}));

vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`REDIRECT:${url}`);
  },
}));
vi.mock("@/lib/auth", () => ({
  requireActiveObra: async () => "obra-1",
  podeVerLotes: h.podeVerLotes,
}));

import LotesLayout from "../layout";

beforeEach(() => {
  h.podeVerLotes.mockReset().mockResolvedValue(false);
});

// A composição "relatórios ou fiscal da usina" é testada em lib/__tests__/auth_pode_ver_lotes.test.ts.
describe("/lotes (layout): quem abre a lista e o detalhe", () => {
  it("quem a regra compartilhada barra (ex.: apontador): volta para a tela inicial com o aviso", async () => {
    await expect(LotesLayout({ children: "filho" })).rejects.toThrow("REDIRECT:/home?aviso=sem-acesso-tela");
    expect(h.podeVerLotes).toHaveBeenCalledWith("obra-1");
  });

  it("quem a regra compartilhada libera passa", async () => {
    h.podeVerLotes.mockResolvedValue(true);
    const el = await LotesLayout({ children: "filho" });
    expect(el).toBeTruthy();
  });
});
