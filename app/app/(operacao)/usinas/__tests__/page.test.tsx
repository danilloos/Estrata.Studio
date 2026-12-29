/**
 * A lista de usinas e o estoque de ligante são contas feitas com notas fiscais. Quem não lê a nota (0248) veria saldo
 * negativo falso: a lista não abre para ele, e o detalhe, onde o fiscal abre lote, sai sem os blocos de ligante.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";

const h = vi.hoisted(() => ({
  podeVerRelatorios: vi.fn<(obra?: string | null) => Promise<boolean>>(),
  listUsinasCRUD: vi.fn(async () => []),
  listEstoqueLigante: vi.fn(async () => []),
  listTanquesByUsina: vi.fn(async () => []),
}));
vi.mock("next/navigation", () => ({
  redirect: (url: string) => { throw new Error(`REDIRECT:${url}`); },
  notFound: () => { throw new Error("NOT_FOUND"); },
}));
vi.mock("@/lib/auth", () => ({
  requireUser: async () => ({}),
  requireActiveObra: async () => "obra-1",
  podeGerirUsina: async () => false,
  podeAbrirLote: async () => true,
  podeReabrirLote: async () => false,
  podeVerRelatorios: h.podeVerRelatorios,
}));
vi.mock("@/lib/usina/queries", () => ({
  listUsinasCRUD: h.listUsinasCRUD,
  listUsinasDisponiveis: async () => [],
  getUsinaById: async () => ({ id: "u1", nome: "Usina Exemplo", codigo: "EX1", ativo: true }),
}));
vi.mock("@/lib/tarefa/queries", () => ({ listMembrosObra: async () => [] }));
vi.mock("@/lib/mapas/queries", () => ({ listUsinasEstoque: async () => [{ usinaId: "u1", saldoLiganteT: -80, saldoRapM3: 12 }] }));
vi.mock("@/lib/bi/queries", () => ({ getProducaoAplicacaoMensal: async () => [], getRelatorioCapMensal: async () => [] }));
vi.mock("@/lib/lote/queries", () => ({ getUsinagemKpis: async () => ({}) }));
vi.mock("@/lib/lote/ciclo/queries", () => ({ listLotesDaUsina: async () => [], listDosagensDaUsina: async () => [] }));
vi.mock("@/lib/estoque_ligante/queries", () => ({ listEstoqueLigante: h.listEstoqueLigante }));
vi.mock("@/lib/nfe/queries", () => ({ listLigantes: async () => [] }));
vi.mock("@/lib/tanque_ligante/queries", () => ({ listTanquesByUsina: h.listTanquesByUsina }));
vi.mock("../UsinaFormPanel", () => ({ UsinaFormPanel: () => null }));
vi.mock("../UsinaMapPanel", () => ({ UsinaMapPanel: () => null }));
vi.mock("../UsinaListagem", () => ({ UsinaListagem: () => null }));
vi.mock("../UsinagemKpiCards", () => ({ UsinagemKpiCards: () => null }));
vi.mock("../UsinasDoClienteLigar", () => ({ UsinasDoClienteLigar: () => null }));
vi.mock("../DefinirCodigoUsina", () => ({ DefinirCodigoUsina: () => null }));
vi.mock("@/components/bi/ProducaoAplicacaoChart", () => ({ ProducaoAplicacaoChart: () => null }));
vi.mock("@/components/bi/RelatorioCapTable", () => ({ RelatorioCapTable: () => null }));
vi.mock("../[id]/LotesDaUsina", () => ({ LotesDaUsina: () => <p>lotes da usina</p> }));
vi.mock("../[id]/DefinirLocalizacaoUsina", () => ({ DefinirLocalizacaoUsina: () => null }));
vi.mock("../[id]/AjusteLiganteFormPanel", () => ({ AjusteLiganteFormPanel: () => <p>ajuste de ligante</p> }));
vi.mock("../[id]/AjusteRapFormPanel", () => ({ AjusteRapFormPanel: () => <p>ajuste de RAP</p> }));
vi.mock("../[id]/EstoqueLiganteListagem", () => ({ EstoqueLiganteListagem: () => <p>saldo por ligante</p> }));
vi.mock("../[id]/TanqueFormPanel", () => ({ TanqueFormPanel: () => <p>novo tanque</p> }));
vi.mock("../[id]/TanqueListagem", () => ({ TanqueListagem: () => <p>tanques</p> }));

import UsinasPage from "../page";
import UsinaDetalhePage from "../[id]/page";

const DE_LIGANTE = ["ajuste de ligante", "saldo por ligante", "novo tanque", "tanques"];
const abrirDetalhe = async () => render(await UsinaDetalhePage({ params: Promise.resolve({ id: "u1" }) }));

describe("usinas e o saldo de ligante", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("lista: quem não vê relatórios volta à tela inicial, sem nenhuma leitura", async () => {
    h.podeVerRelatorios.mockResolvedValue(false);
    await expect(UsinasPage()).rejects.toThrow("REDIRECT:/home?aviso=sem-acesso-tela");
    expect(h.listUsinasCRUD).not.toHaveBeenCalled();
  });

  it("lista: quem vê relatórios entra", async () => {
    h.podeVerRelatorios.mockResolvedValue(true);
    render(await UsinasPage());
    expect(screen.getByTestId("usinas-page")).toBeInTheDocument();
  });

  it("detalhe do fiscal: lotes e RAP ficam; nada de ligante é lido nem mostrado; o voltar vai para os lotes", async () => {
    h.podeVerRelatorios.mockResolvedValue(false);
    await abrirDetalhe();
    expect(screen.getByText("lotes da usina")).toBeInTheDocument();
    expect(screen.getByTestId("usina-saldo-rap-card")).toBeInTheDocument();
    expect(screen.queryByTestId("usina-saldo-ligante-card")).toBeNull();
    for (const texto of DE_LIGANTE) expect(screen.queryByText(texto)).toBeNull();
    expect(h.listEstoqueLigante).not.toHaveBeenCalled();
    expect(h.listTanquesByUsina).not.toHaveBeenCalled();
    expect(screen.getByRole("link", { name: /Lotes/ })).toHaveAttribute("href", "/lotes");
  });

  it("detalhe de quem vê relatórios: tudo como antes", async () => {
    h.podeVerRelatorios.mockResolvedValue(true);
    await abrirDetalhe();
    expect(screen.getByTestId("usina-saldo-ligante-card")).toBeInTheDocument();
    for (const texto of DE_LIGANTE) expect(screen.getByText(texto)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Usinas/ })).toHaveAttribute("href", "/usinas");
  });
});
