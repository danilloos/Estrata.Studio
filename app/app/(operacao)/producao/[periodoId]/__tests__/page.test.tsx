import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";

/**
 * Página do período: o gatilho de cadastro de produção só existe com o período `aberto`
 * (o banco recusa produção em período não-aberto — migration 0154). Passe visual de 2026-12-04, D2.
 */

const getPeriodoMedicao = vi.fn();

vi.mock("next/navigation", () => ({ notFound: () => { throw new Error("notFound"); } }));
vi.mock("next/link", () => ({ default: ({ children }: { children: React.ReactNode }) => <a>{children}</a> }));
const podeVerValor = vi.fn();
vi.mock("@/lib/auth", () => ({
  getActiveObraContext: async () => ({ obraId: "obra-1" }),
  podeReabrirPeriodo: async () => true,
  podeVerValor: (...a: unknown[]) => podeVerValor(...a),
}));
const listAplicacoesAbertasDoPeriodo = vi.fn();
vi.mock("@/lib/trecho/periodo/queries", () => ({
  getPeriodoMedicao: (...a: unknown[]) => getPeriodoMedicao(...a),
  listAplicacoesAbertasDoPeriodo: (...a: unknown[]) => listAplicacoesAbertasDoPeriodo(...a),
}));
const listProducaoByPeriodo = vi.fn();
vi.mock("@/lib/trecho/producao/queries", () => ({
  listProducaoByPeriodo: (...a: unknown[]) => listProducaoByPeriodo(...a),
}));
vi.mock("@/lib/empreiteira/queries", () => ({ listEmpreiteirasForProducaoSelect: async () => [] }));
vi.mock("../ProducaoFormPanel", () => ({ ProducaoFormPanel: () => <div data-testid="producao-form-panel" /> }));
vi.mock("../ProducaoListagem", () => ({
  ProducaoListagem: (p: { periodoStatus?: string }) => <div data-testid="producao-listagem-mock" data-status={p.periodoStatus} />,
}));
vi.mock("../PeriodoStatusActions", () => ({
  PeriodoStatusActions: (p: { lancamentosSemValor?: number }) => (
    <div data-testid="periodo-status-actions" data-sem-valor={p.lancamentosSemValor} />
  ),
}));

import PeriodoDetalhePage from "../page";

function periodo(status: string) {
  return {
    id: "p-1",
    mes_referencia: "2026-07-01",
    numero: 1,
    status,
    aberto_em: "2026-07-01",
    fechado_em: null,
    valor_acumulado: null,
    empreiteira_id: "e-1",
    empreiteira_nome: "Construtora ABC",
    qtd_etapas: 0,
    criado_em: "2026-07-01T10:00:00Z",
    atualizado_em: null,
  };
}

async function renderPage(status: string) {
  getPeriodoMedicao.mockResolvedValue(periodo(status));
  const ui = await PeriodoDetalhePage({ params: Promise.resolve({ periodoId: "p-1" }) });
  render(ui);
}

describe("/producao/[periodoId] — gatilho de cadastro por status", () => {
  beforeEach(() => {
    getPeriodoMedicao.mockReset();
    listAplicacoesAbertasDoPeriodo.mockReset();
    listAplicacoesAbertasDoPeriodo.mockResolvedValue([]);
    podeVerValor.mockReset();
    podeVerValor.mockResolvedValue(false);
    listProducaoByPeriodo.mockReset();
    listProducaoByPeriodo.mockResolvedValue({
      rows: [],
      kpis: { total_etapas: 0, quantidade_total: { m3: 0, m2: 0, t: 0 }, valor_total: 0 },
    });
  });

  it("operador não vê o cartão 'Valor total' e as consultas vão sem valor", async () => {
    await renderPage("aberto");
    expect(podeVerValor).toHaveBeenCalledWith("obra-1");
    expect(screen.queryByText("Valor total")).toBeNull();
    expect(getPeriodoMedicao).toHaveBeenCalledWith("p-1", "obra-1", false);
    expect(listProducaoByPeriodo).toHaveBeenCalledWith("p-1", "obra-1", false);
  });

  it("gestor vê o cartão 'Valor total' e as consultas pedem o valor", async () => {
    podeVerValor.mockResolvedValue(true);
    await renderPage("aberto");
    expect(screen.getByText("Valor total")).toBeInTheDocument();
    expect(getPeriodoMedicao).toHaveBeenCalledWith("p-1", "obra-1", true);
    expect(listProducaoByPeriodo).toHaveBeenCalledWith("p-1", "obra-1", true);
  });

  it("período aberto com aplicação aberta: mostra a lista e consulta pelo período e pela obra", async () => {
    listAplicacoesAbertasDoPeriodo.mockResolvedValue([
      { id: "a1", data_aplicacao: "2026-07-10", quantidade_t: 5, rodovia: "BR-116", km_inicial: 1, km_final: 2 },
    ]);
    await renderPage("aberto");
    expect(listAplicacoesAbertasDoPeriodo).toHaveBeenCalledWith("p-1", "obra-1");
    expect(screen.getByTestId("aplicacoes-abertas-periodo")).toBeInTheDocument();
  });

  it("período aberto sem aplicação aberta: não mostra a lista", async () => {
    await renderPage("aberto");
    expect(screen.queryByTestId("aplicacoes-abertas-periodo")).toBeNull();
  });

  it.each(["fechado", "em_fechamento", "cancelado"])(
    "período %s: não oferece o cadastro de produção, mas mantém os botões de status",
    async (status) => {
      await renderPage(status);
      expect(screen.queryByTestId("producao-form-panel")).toBeNull();
      expect(screen.getByTestId("periodo-status-actions")).toBeInTheDocument();
    }
  );

  it("período aberto: oferece o cadastro (comportamento de hoje)", async () => {
    await renderPage("aberto");
    expect(screen.getByTestId("producao-form-panel")).toBeInTheDocument();
  });

  it("a lista recebe o status do período (decide se 'Informar valor' aparece)", async () => {
    await renderPage("fechado");
    expect(screen.getByTestId("producao-listagem-mock")).toHaveAttribute("data-status", "fechado");
  });

  describe("lançamentos sem valor para a confirmação do fechamento", () => {
    const rows = [{ valor_unitario: null }, { valor_unitario: 5 }, { valor_unitario: null }];
    const kpis = { total_etapas: 3, quantidade_total: { m3: 0, m2: 0, t: 0 }, valor_total: 0 };

    it("quem vê valor: conta as linhas sem valor", async () => {
      podeVerValor.mockResolvedValue(true);
      listProducaoByPeriodo.mockResolvedValue({ rows, kpis });
      await renderPage("aberto");
      expect(screen.getByTestId("periodo-status-actions")).toHaveAttribute("data-sem-valor", "2");
    });

    it("quem não vê valor: zero (as linhas vêm sem valor, a contagem não vaza)", async () => {
      listProducaoByPeriodo.mockResolvedValue({ rows, kpis });
      await renderPage("aberto");
      expect(screen.getByTestId("periodo-status-actions")).toHaveAttribute("data-sem-valor", "0");
    });
  });
});
