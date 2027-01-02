import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { PeriodoListagem } from "../PeriodoListagem";
import type { PeriodoMedicaoListRow } from "@/lib/trecho/periodo/schema";

/**
 * PeriodoListagem (T-29 step 1) — testes do DataTable de períodos.
 *
 * Cobre: render de colunas, status StatusBadge (4 estados), formatação
 * moeda pt-BR (R$), formatação mês ref (Jul/2026), click → router.push.
 */

// Mock next/navigation — necessário para useRouter em JSDOM.
const pushMock = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: pushMock, replace: vi.fn(), refresh: vi.fn() }),
}));

const buildRow = (
  overrides: Partial<PeriodoMedicaoListRow> = {}
): PeriodoMedicaoListRow => ({
  id: "p-1",
  mes_referencia: "2026-07-01",
  numero: 1,
  status: "aberto",
  aberto_em: "2026-07-01",
  fechado_em: null,
  valor_acumulado: null,
  empreiteira_id: "e-1",
  empreiteira_nome: "Construtora ABC",
  qtd_etapas: 0,
  criado_em: "2026-07-01T10:00:00Z",
  ...overrides,
});

describe("PeriodoListagem", () => {
  beforeEach(() => {
    pushMock.mockReset();
  });

  it("renderiza header com count (singular quando 1 row)", () => {
    render(<PeriodoListagem rows={[buildRow()]} />);
    expect(screen.getByText(/1 registro/)).toBeInTheDocument();
  });

  it("renderiza header com count (plural quando >1 row)", () => {
    render(
      <PeriodoListagem
        rows={[buildRow({ id: "p-1" }), buildRow({ id: "p-2" })]}
      />
    );
    expect(screen.getByText(/2 registros/)).toBeInTheDocument();
  });

  it("formata mês referência ISO para 'Jul/2026'", () => {
    render(<PeriodoListagem rows={[buildRow({ mes_referencia: "2026-07-01" })]} />);
    expect(screen.getByText("Jul/2026")).toBeInTheDocument();
  });

  it("formata valor acumulado em R$ pt-BR", () => {
    render(
      <PeriodoListagem
        rows={[buildRow({ valor_acumulado: 12345.5 })]}
        podeVerValor
      />
    );
    // pt-BR: "R$ 12.345,50"
    expect(screen.getByText(/R\$\s*12\.345,50/)).toBeInTheDocument();
  });

  it("exibe '—' para valor acumulado null", () => {
    render(<PeriodoListagem rows={[buildRow({ valor_acumulado: null })]} podeVerValor />);
    expect(screen.getAllByText("—").length).toBeGreaterThanOrEqual(1);
  });

  it("operador não vê a coluna de valor acumulado nem 'R$ 0,00'", () => {
    render(<PeriodoListagem rows={[buildRow({ valor_acumulado: null })]} />);
    expect(screen.queryByText(/Valor acumulado/i)).toBeNull();
    expect(screen.queryByText(/R\$/)).toBeNull();
  });

  // T-272 F8 (D8): o rótulo vem do mapa do módulo (o mesmo do detalhe do período), não do selo genérico
  // (que mostrava "Aprovado"/"Em execução"/"Liberado"/"Bloqueado"); a cor continua a do selo.
  it("exibe 'Aberto' quando status='aberto'", () => {
    render(<PeriodoListagem rows={[buildRow({ status: "aberto" })]} />);
    expect(screen.getByText("Aberto")).toBeInTheDocument();
  });

  it("exibe 'Em fechamento' quando status='em_fechamento'", () => {
    render(
      <PeriodoListagem rows={[buildRow({ status: "em_fechamento" })]} />
    );
    expect(screen.getByText("Em fechamento")).toBeInTheDocument();
  });

  it("exibe 'Fechado' quando status='fechado' (não 'Liberado')", () => {
    render(<PeriodoListagem rows={[buildRow({ status: "fechado" })]} />);
    expect(screen.getByText("Fechado")).toBeInTheDocument();
    expect(screen.queryByText("Liberado")).toBeNull();
  });

  it("exibe 'Cancelado' quando status='cancelado'", () => {
    render(<PeriodoListagem rows={[buildRow({ status: "cancelado" })]} />);
    expect(screen.getByText("Cancelado")).toBeInTheDocument();
  });

  it("click na linha navega para /producao/[id]", () => {
    render(<PeriodoListagem rows={[buildRow({ id: "p-click" })]} />);
    // DataTable com onRowClick: <tr role="button">. Click em qualquer lugar da linha.
    const row = document.querySelector('tr[data-row-key="p-click"]');
    expect(row).not.toBeNull();
    fireEvent.click(row!);
    expect(pushMock).toHaveBeenCalledWith("/producao/p-click");
  });

  it("exibe empty state quando rows=[]", () => {
    render(<PeriodoListagem rows={[]} />);
    expect(
      screen.getByText(/Nenhum período de medição cadastrado/)
    ).toBeInTheDocument();
  });
});
