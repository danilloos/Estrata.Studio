import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, within } from "@testing-library/react";

/**
 * Página /pavimento: campanhas da concessão com executora, período e km que não atendem.
 * Quem só consulta não vê "Nova campanha"; o botão e a action usam `podeEscreverConcessao`.
 */
const h = vi.hoisted(() => ({
  projetoId: "p1" as string | null,
  pode: true,
  campanhas: [] as unknown[],
  resumo: {} as Record<string, unknown[]>,
  falha: false,
}));

vi.mock("@/lib/auth", () => ({
  requireUser: async () => ({ id: "u1" }),
  getActiveObraContext: async () => ({ obraId: "o1", projetoId: h.projetoId }),
  podeEscreverConcessao: async () => h.pode,
}));
vi.mock("@/lib/pavimento/monitoracao/queries", () => ({
  listCampanhas: async () => {
    if (h.falha) throw new Error("listCampanhas");
    return h.campanhas;
  },
  getResumo: async (id: string) => h.resumo[id] ?? [],
}));
vi.mock("@/lib/pavimento/monitoracao/actions", () => ({ criarCampanhaAction: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }) }));

import CampanhasPagina from "../page";

const CAMP = {
  id: "c1",
  projeto_id: "p1",
  nome: "Campanha de verão",
  executora: "Executora Exemplo",
  contrato_numero: null,
  data_ini: "2027-03-01",
  data_fim: "2027-03-15",
  observacao: null,
  criado_em: "2027-03-16T10:00:00Z",
};

async function abrir() {
  return render(await CampanhasPagina());
}

beforeEach(() => {
  h.projetoId = "p1";
  h.pode = true;
  h.campanhas = [CAMP];
  h.resumo = {
    c1: [
      { campanha_id: "c1", parametro: "IRI", km_nao_atende: 2.4 },
      { campanha_id: "c1", parametro: "IRI", km_nao_atende: 1 },
      { campanha_id: "c1", parametro: "ATR", km_nao_atende: 0 },
    ],
  };
  h.falha = false;
});

describe("página /pavimento", () => {
  it("mostra a campanha com executora, período e os km que não atendem por parâmetro", async () => {
    await abrir();
    expect(screen.getByRole("heading", { level: 1, name: "Monitoração do pavimento" })).toBeInTheDocument();
    const linha = screen.getByRole("row", { name: /Campanha de verão/ });
    expect(within(linha).getByRole("link", { name: "Campanha de verão" })).toHaveAttribute("href", "/pavimento/c1");
    expect(within(linha).getByText("Executora Exemplo")).toBeInTheDocument();
    expect(within(linha).getByText("01/03/2027 a 15/03/2027")).toBeInTheDocument();
    expect(within(linha).getByText("IRI: 3,40 km")).toBeInTheDocument();
    expect(within(linha).queryByText(/ATR/)).toBeNull();
    // A soma é de km de faixa: o cabeçalho diz isso.
    expect(screen.getByRole("columnheader", { name: "Km de faixa que não atendem" })).toBeInTheDocument();
  });

  it("campanha sem leitura e campanha sem km fora do limite dizem isso em palavras", async () => {
    h.campanhas = [CAMP, { ...CAMP, id: "c2", nome: "Campanha de inverno" }];
    h.resumo = { c1: [{ campanha_id: "c1", parametro: "IRI", km_nao_atende: 0 }] };
    await abrir();
    expect(within(screen.getByRole("row", { name: /verão/ })).getByText("Nenhum km fora do limite")).toBeInTheDocument();
    expect(within(screen.getByRole("row", { name: /inverno/ })).getByText("Sem leituras ainda")).toBeInTheDocument();
  });

  it("quem escreve vê 'Nova campanha'; quem só consulta não vê", async () => {
    await abrir();
    expect(screen.getByRole("button", { name: /nova campanha/i })).toBeInTheDocument();
  });

  it("leitor: sem 'Nova campanha', mas com a lista e os downloads", async () => {
    h.pode = false;
    await abrir();
    expect(screen.queryByRole("button", { name: /nova campanha/i })).toBeNull();
    expect(screen.getByRole("link", { name: "Campanha de verão" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /baixar planilha-modelo/i })).toHaveAttribute("href", "/modelos/modelo-monitoracao-pavimento.xlsx");
    expect(screen.getByRole("link", { name: /baixar manual para terceiros/i })).toHaveAttribute("href", "/modelos/manual-monitoracao-pavimento.pdf");
  });

  it("lista vazia: diz por que e qual é o próximo passo, sem confundir com erro", async () => {
    h.campanhas = [];
    await abrir();
    expect(screen.getByText("Nenhuma campanha ainda")).toBeInTheDocument();
    expect(screen.getByText(/crie a primeira campanha/i)).toBeInTheDocument();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("erro de leitura mostra o estado de erro, nunca a lista vazia", async () => {
    h.falha = true;
    await abrir();
    expect(screen.getByRole("alert")).toHaveTextContent(/não foi possível ler as campanhas/i);
    expect(screen.queryByText("Nenhuma campanha ainda")).toBeNull();
  });

  it("obra sem concessão: explica o que fazer", async () => {
    h.projetoId = null;
    await abrir();
    expect(screen.getByText("Esta obra não está ligada a uma concessão")).toBeInTheDocument();
  });
});
