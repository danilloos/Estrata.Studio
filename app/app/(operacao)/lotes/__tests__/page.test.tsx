import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";

/**
 * T-250 4a-b (DECISÃO-80): o cadastro antigo de lote (ticket digitado) sai de `/lotes`;
 * o lote nasce na usina (abrir lote) e as saídas somam a quantidade. Lotes antigos
 * continuam listados.
 *
 * 2b (campo): o fiscal da usina (sem relatórios) recebe a situação do laboratório de TODOS os lotes da página
 * numa só leitura; quem vê relatórios e o apontador não recebem nada disso.
 */
const h = vi.hoisted(() => ({
  listLotes: vi.fn(),
  podeVerRelatorios: vi.fn<(obra?: string | null) => Promise<boolean>>(),
  podeFiscalizarUsina: vi.fn<(obra?: string | null) => Promise<boolean>>(),
  situacoes: vi.fn(),
  listUsinas: vi.fn(),
  podeAbrirLote: vi.fn<(usina: string) => Promise<boolean>>(),
  massaDosLotes: vi.fn(),
  propsListagem: null as Record<string, unknown> | null,
}));
vi.mock("@/lib/auth", () => ({
  getActiveObraContext: async () => ({ obraId: "o1", projetoId: "p1" }),
  podeVerRelatorios: (o?: string | null) => h.podeVerRelatorios(o),
  podeFiscalizarUsina: (o?: string | null) => h.podeFiscalizarUsina(o),
  podeAbrirLote: (u: string) => h.podeAbrirLote(u),
}));
vi.mock("@/lib/usina/queries", () => ({ listUsinas: (o: string) => h.listUsinas(o) }));
vi.mock("@/lib/lote/escopo", () => ({ massaDosLotes: (...a: unknown[]) => h.massaDosLotes(...a) }));
vi.mock("@/lib/lote/queries", () => ({ listLotes: h.listLotes }));
vi.mock("@/lib/lote/detalhe/media", () => ({ situacoesLaboratorioDosLotes: (...a: unknown[]) => h.situacoes(...a) }));
vi.mock("../LoteListagem", () => ({
  LoteListagem: (p: { rows: { id: string }[] } & Record<string, unknown>) => {
    h.propsListagem = p;
    return <ul data-testid="lote-listagem">{p.rows.map((r) => <li key={r.id}>{r.id}</li>)}</ul>;
  },
}));

import LotesPage from "../page";

beforeEach(() => {
  h.propsListagem = null;
  h.listLotes.mockReset().mockResolvedValue({ rows: [{ id: "lote-antigo" }, { id: "lote-2" }], total: 2 });
  h.podeVerRelatorios.mockReset().mockResolvedValue(true);
  h.podeFiscalizarUsina.mockReset().mockResolvedValue(false);
  h.massaDosLotes.mockReset().mockResolvedValue({ "lote-antigo": { aplicada: 10, devolvida: 0 } });
  h.listUsinas.mockReset().mockResolvedValue([]);
  h.podeAbrirLote.mockReset().mockResolvedValue(false);
  h.situacoes.mockReset().mockResolvedValue(new Map([["lote-antigo", "aprovado"], ["lote-2", "reprovado"]]));
});

describe("/lotes", () => {
  it("lista os lotes (antigos inclusive) e não oferece mais o cadastro por ticket digitado", async () => {
    render(await LotesPage({ searchParams: Promise.resolve({}) }));
    expect(screen.getByText("lote-antigo")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /novo lote/i })).toBeNull();
    expect(screen.getByText(/abra o lote na tela da usina/i)).toBeInTheDocument();
  });

  it("0263: a massa aplicada sai em uma leitura para os lotes da página e vai à lista em separado", async () => {
    render(await LotesPage({ searchParams: Promise.resolve({}) }));
    expect(h.massaDosLotes).toHaveBeenCalledWith("o1", ["lote-antigo", "lote-2"]);
    expect(h.propsListagem?.massas).toEqual({ "lote-antigo": { aplicada: 10, devolvida: 0 } });
  });

  it("quem abre lote recebe o caminho direto para a tela de cada usina em que pode abrir (DECISÃO-456)", async () => {
    h.listUsinas.mockResolvedValue([{ id: "u1", nome: "Usina Norte", cnpj: null }, { id: "u2", nome: "Usina Sul", cnpj: null }]);
    h.podeAbrirLote.mockImplementation(async (u) => u === "u1");
    render(await LotesPage({ searchParams: Promise.resolve({}) }));
    expect(h.listUsinas).toHaveBeenCalledWith("o1");
    expect(screen.getByRole("link", { name: "Abrir lote em Usina Norte" })).toHaveAttribute("href", "/usinas/u1");
    expect(screen.queryByRole("link", { name: /Usina Sul/ })).toBeNull();
  });

  it("quem vê relatórios: a lista não muda (nada de situação de laboratório, nem leitura de fichas)", async () => {
    render(await LotesPage({ searchParams: Promise.resolve({}) }));
    expect(h.situacoes).not.toHaveBeenCalled();
    expect(h.podeFiscalizarUsina).not.toHaveBeenCalled();
    expect(h.propsListagem?.situacoesLaboratorio).toBeUndefined();
  });

  it("fiscal da usina: uma leitura para todos os lotes da página; a lista recebe só as palavras", async () => {
    h.podeVerRelatorios.mockResolvedValue(false);
    h.podeFiscalizarUsina.mockResolvedValue(true);
    render(await LotesPage({ searchParams: Promise.resolve({}) }));
    expect(h.situacoes).toHaveBeenCalledTimes(1);
    expect(h.situacoes).toHaveBeenCalledWith("o1", ["lote-antigo", "lote-2"]);
    expect(h.propsListagem?.situacoesLaboratorio).toEqual({ "lote-antigo": "aprovado", "lote-2": "reprovado" });
  });

  it("sem relatórios e sem ser fiscal da usina (apontador): nada de laboratório", async () => {
    h.podeVerRelatorios.mockResolvedValue(false);
    h.podeFiscalizarUsina.mockResolvedValue(false);
    render(await LotesPage({ searchParams: Promise.resolve({}) }));
    expect(h.situacoes).not.toHaveBeenCalled();
    expect(h.propsListagem?.situacoesLaboratorio).toBeUndefined();
  });
});
