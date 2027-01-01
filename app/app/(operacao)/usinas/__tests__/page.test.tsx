/**
 * A lista de usinas mostra produção e notas: só abre para quem vê relatórios. O detalhe, onde o fiscal da usina abre lote,
 * mostra a ele as contas de ligante (chegadas confirmadas, sem preço), mas não o cadastro de tanques.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";

const h = vi.hoisted(() => ({
  podeGerirUsina: vi.fn<(obra?: string | null) => Promise<boolean>>(),
  podeVerRelatorios: vi.fn<(obra?: string | null) => Promise<boolean>>(),
  listUsinasCRUD: vi.fn(async () => []),
  podeVerLigantes: vi.fn<(obra?: string | null) => Promise<boolean>>(),
  lerContasResumo: vi.fn(),
  listTanquesByUsina: vi.fn(async () => []),
}));
vi.mock("next/navigation", () => ({
  redirect: (url: string) => { throw new Error(`REDIRECT:${url}`); },
  notFound: () => { throw new Error("NOT_FOUND"); },
}));
vi.mock("@/lib/auth", () => ({
  requireUser: async () => ({}),
  requireActiveObra: async () => "obra-1",
  podeGerirUsina: h.podeGerirUsina,
  podeAbrirLote: async () => true,
  podeReabrirLote: async () => false,
  podeVerRelatorios: h.podeVerRelatorios,
  podeVerLigantes: h.podeVerLigantes,
}));
vi.mock("@/lib/usina/queries", () => ({
  listUsinasCRUD: h.listUsinasCRUD,
  listUsinasDisponiveis: async () => [],
  getUsinaById: async () => ({ id: "u1", nome: "Usina Exemplo", codigo: "EX1", ativo: true }),
}));
vi.mock("@/lib/tarefa/queries", () => ({ listMembrosObra: async () => [] }));
vi.mock("@/lib/mapas/queries", () => ({ listUsinasEstoque: async () => [] }));
vi.mock("@/lib/estoque_rap/queries", () => ({ listEstoqueRap: async () => [{ usina_id: "u1", usina_nome: "Usina Exemplo", saldo_t: 12, estimado: false }] }));
vi.mock("@/lib/bi/queries", () => ({ getProducaoAplicacaoMensal: async () => [], getRelatorioCapMensal: async () => [] }));
vi.mock("@/lib/lote/queries", () => ({ getUsinagemKpis: async () => ({}) }));
vi.mock("@/lib/lote/ciclo/queries", () => ({ listLotesDaUsina: async () => [], listDosagensDaUsina: async () => [] }));
vi.mock("@/lib/ligante_conta/resumo", () => ({ lerContasResumo: h.lerContasResumo }));
vi.mock("@/lib/cadastro/pendentes", () => ({ cadastrosPendentes: async () => [] }));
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
vi.mock("../[id]/AjusteRapFormPanel", () => ({ AjusteRapFormPanel: () => <p>ajuste de RAP</p> }));
vi.mock("../[id]/TanqueFormPanel", () => ({ TanqueFormPanel: () => <p>novo tanque</p> }));
vi.mock("../[id]/TanqueListagem", () => ({ TanqueListagem: () => <p>tanques</p> }));

import UsinasPage from "../page";
import UsinaDetalhePage from "../[id]/page";

const DE_TANQUE = ["novo tanque", "tanques"];
const CONTAS = [
  { id: "c1", usinaId: "u1", liganteNome: "CAP 50/70", saldoT: 96.2, situacao: "em_dia" },
  { id: "c2", usinaId: "u1", liganteNome: "RR-2C", saldoT: null, situacao: "nao_aberta" },
  { id: "c3", usinaId: "u2", liganteNome: "CAP 30/45", saldoT: 1, situacao: "em_dia" },
];
const abrirDetalhe = async () => render(await UsinaDetalhePage({ params: Promise.resolve({ id: "u1" }) }));

describe("usinas e as contas de ligante", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    h.podeGerirUsina.mockResolvedValue(true);
    h.podeVerLigantes.mockResolvedValue(true);
    h.lerContasResumo.mockResolvedValue(CONTAS);
  });

  it("lista: quem não vê relatórios volta à tela inicial, sem nenhuma leitura", async () => {
    h.podeVerRelatorios.mockResolvedValue(false);
    await expect(UsinasPage()).rejects.toThrow("REDIRECT:/home?aviso=sem-acesso-tela");
    expect(h.listUsinasCRUD).not.toHaveBeenCalled();
  });

  it("lista: quem vê relatórios entra", async () => {
    h.podeVerRelatorios.mockResolvedValue(true);
    h.podeGerirUsina.mockResolvedValue(false);
    render(await UsinasPage());
    expect(screen.getByTestId("usinas-page")).toBeInTheDocument();
  });

  it("detalhe do fiscal: lotes, RAP e contas de ligante; tanque não é lido nem mostrado; o voltar vai para os lotes", async () => {
    h.podeVerRelatorios.mockResolvedValue(false);
    await abrirDetalhe();
    expect(screen.getByText("lotes da usina")).toBeInTheDocument();
    expect(screen.getByTestId("usina-saldo-rap-card")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /CAP 50\/70/ })).toHaveAttribute("href", "/ligantes/c1");
    for (const texto of DE_TANQUE) expect(screen.queryByText(texto)).toBeNull();
    expect(h.listTanquesByUsina).not.toHaveBeenCalled();
    expect(screen.getByRole("link", { name: /Lotes/ })).toHaveAttribute("href", "/lotes");
  });

  it("detalhe de quem vê relatórios: uma linha por conta desta usina, mais os tanques", async () => {
    h.podeVerRelatorios.mockResolvedValue(true);
    await abrirDetalhe();
    const bloco = screen.getByTestId("usina-ligantes");
    expect(within(bloco).getAllByRole("listitem").map((li) => li.textContent?.replace(/\u00a0/g, " "))).toEqual(["CAP 50/7096,2 tEm dia", "RR-2CSem saldoConta não aberta"]);
    for (const texto of DE_TANQUE) expect(screen.getByText(texto)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Usinas/ })).toHaveAttribute("href", "/usinas");
  });

  it("detalhe de quem vê relatórios e não gere a usina: lê os tanques, sem cadastrar tanque nem ajustar RAP", async () => {
    h.podeVerRelatorios.mockResolvedValue(true);
    h.podeGerirUsina.mockResolvedValue(false);
    await abrirDetalhe();
    expect(screen.getByText("tanques")).toBeInTheDocument();
    expect(screen.getByTestId("usina-saldo-rap-card")).toBeInTheDocument();
    expect(screen.queryByText("novo tanque")).toBeNull();
    expect(screen.queryByText("ajuste de RAP")).toBeNull();
  });

  it("detalhe sem conta, e detalhe com falha de leitura: frases diferentes", async () => {
    h.podeVerRelatorios.mockResolvedValue(true);
    h.lerContasResumo.mockResolvedValue([]);
    const { unmount } = await abrirDetalhe();
    expect(screen.getByTestId("usina-ligantes")).toHaveTextContent("Esta usina ainda não tem conta de ligante.");
    unmount();
    h.lerContasResumo.mockResolvedValue(null);
    await abrirDetalhe();
    expect(screen.getByTestId("usina-ligantes")).toHaveTextContent("Não foi possível ler as contas de ligante.");
  });

  it("detalhe de quem não abre Ligantes: o bloco nem é lido", async () => {
    h.podeVerRelatorios.mockResolvedValue(false);
    h.podeVerLigantes.mockResolvedValue(false);
    await abrirDetalhe();
    expect(screen.queryByTestId("usina-ligantes")).toBeNull();
    expect(h.lerContasResumo).not.toHaveBeenCalled();
  });
});
