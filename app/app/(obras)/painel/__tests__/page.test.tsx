import { describe, it, expect, vi, beforeEach } from "vitest";
import type { ReactElement } from "react";

const m = vi.hoisted(() => ({
  redirect: vi.fn((url: string) => { throw new Error(`redirect:${url}`); }),
  verPainel: vi.fn(),
  obras: vi.fn(),
  fichas: vi.fn(),
  camadas: vi.fn(),
}));

vi.mock("next/navigation", () => ({ redirect: m.redirect }));
vi.mock("@/lib/obra/escolha_queries", () => ({ carregarObrasParaEscolha: m.obras }));
vi.mock("@/lib/obra/marca_queries", () => ({
  podeVerPainel: m.verPainel,
  carregarMarca: async () => ({ tenantNome: "Concessionária Exemplo", tenantLogoUrl: null, concessoes: [] }),
}));
vi.mock("@/lib/obra/painel_queries", () => ({ carregarContagemFichas: m.fichas }));
vi.mock("@/lib/obra/pontos_queries", () => ({ carregarContagemCamadas: m.camadas }));
vi.mock("@/components/obras/PainelGeral", () => ({ PainelGeral: () => null }));

import PainelPage from "../page";

type Props = {
  obras: unknown[]; fichas: unknown[]; fichasIndisponiveis: boolean;
  contagemCamadas: Record<string, number> | null;
};

beforeEach(() => vi.clearAllMocks());

describe("T-210 /painel", () => {
  it("quem não é admin volta para /obras sem ler nada", async () => {
    m.verPainel.mockResolvedValue(false);
    await expect(PainelPage()).rejects.toThrow("redirect:/obras");
    expect(m.obras).not.toHaveBeenCalled();
  });

  it("sem sessão vai para o login", async () => {
    m.verPainel.mockResolvedValue(true);
    m.obras.mockResolvedValue(null);
    await expect(PainelPage()).rejects.toThrow("redirect:/login?next=/painel");
  });

  it("admin vê as concessões somadas; falha das fichas vira aviso", async () => {
    m.verPainel.mockResolvedValue(true);
    m.obras.mockResolvedValue([
      { id: "o1", projeto_id: "p1", projeto_nome: "Rota", situacao: "ativo", tipo_rotulo: null },
    ]);
    m.fichas.mockResolvedValue(null);
    m.camadas.mockResolvedValue({ furos: 4, jazidas: 1, pedreiras: 0, usinas: 2 });
    const el = (await PainelPage()) as ReactElement<Props>;
    expect(m.fichas).toHaveBeenCalledWith(["p1"]);
    expect(el.props.fichasIndisponiveis).toBe(true);
    expect(el.props.fichas).toEqual([]);
    expect(m.camadas).toHaveBeenCalled();
    expect(el.props.contagemCamadas).toEqual({ furos: 4, jazidas: 1, pedreiras: 0, usinas: 2 });
  });
});
