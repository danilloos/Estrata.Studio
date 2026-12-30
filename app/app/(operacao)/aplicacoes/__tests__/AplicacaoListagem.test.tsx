import { describe, it, expect } from "vitest";
import { render, screen, within } from "@testing-library/react";
import { AplicacaoListagem } from "../AplicacaoListagem";
import type { AplicacaoListRow } from "@/lib/trecho/aplicacao/schema";

/**
 * AplicacaoListagem (T-28) — testes do DataTable de aplicações.
 *
 * Cobre: render de colunas, motivo StatusBadge, empty state, formatação
 * de KM (notação rodoviária padrão), área/massa pt-BR.
 */

const buildRow = (
  overrides: Partial<AplicacaoListRow> = {}
): AplicacaoListRow => ({
  id: "ap-1",
  data_aplicacao: "2026-07-15",
  rodovia: "BR-116",
  km_inicial: 100,
  km_final: 100.5,
  sentido: "crescente",
  pista: "principal",
  faixa: "faixa_1",
  latitude: -23.5,
  longitude: -46.6,
  motivo_aplicacao: "manutencao_corretiva",
  espessura_mm: 50,
  area_m2: 1240,
  quantidade_t: 62,
  temperatura_c: 155,
  observacao: null,
  lote_id: null,
  lote_ticket: null,
  usina_id: null,
  usina_nome: null,
  periodo: null,
  trecho_id: "tr-1",
  criado_em: "2026-07-15T10:00:00Z",
  ...overrides,
});

describe("AplicacaoListagem", () => {
  it("renderiza header com count (singular quando 1 row)", () => {
    render(<AplicacaoListagem rows={[buildRow()]} />);
    expect(screen.getByText(/1 registro/)).toBeInTheDocument();
  });

  it("renderiza header com count (plural quando >1 row)", () => {
    render(
      <AplicacaoListagem
        rows={[buildRow({ id: "ap-1" }), buildRow({ id: "ap-2" })]}
      />
    );
    expect(screen.getByText(/2 registros/)).toBeInTheDocument();
  });

  it("formata data ISO para DD/MM/YYYY", () => {
    render(<AplicacaoListagem rows={[buildRow({ data_aplicacao: "2026-07-15" })]} />);
    expect(screen.getByText("15/07/2026")).toBeInTheDocument();
  });

  it("formata KM range como 'km+metro — km+metro'", () => {
    render(
      <AplicacaoListagem rows={[buildRow({ km_inicial: 100, km_final: 100.5 })]} />
    );
    expect(screen.getByText("100+000 — 100+500")).toBeInTheDocument();
  });

  it("formata área em m² pt-BR", () => {
    render(<AplicacaoListagem rows={[buildRow({ area_m2: 1240 })]} />);
    expect(screen.getByText("1.240 m²")).toBeInTheDocument();
  });

  it("formata massa em t pt-BR", () => {
    render(<AplicacaoListagem rows={[buildRow({ quantidade_t: 62 })]} />);
    expect(screen.getByText("62 t")).toBeInTheDocument();
  });

  it.each([
    ["manutencao_corretiva", "Manutenção corretiva"],
    ["conservacao_especial_programada", "Conservação especial programada"],
    ["ampliacao_capacidade", "Ampliação de capacidade"],
  ] as const)("selo do motivo mostra o nome do motivo (%s), nunca o texto padrão do tom", (motivo, rotulo) => {
    render(<AplicacaoListagem rows={[buildRow({ motivo_aplicacao: motivo })]} />);
    expect(screen.getByText(rotulo)).toBeInTheDocument();
    expect(screen.queryByText(/^(Reprovado|Em execução|Liberado)$/)).toBeNull();
  });

  it("T-250 6d: aplicação aberta pela descarga (área nula) mostra 'Em aberto', não 'Reprovado'; área 'em aberto'", () => {
    render(<AplicacaoListagem rows={[buildRow({ motivo_aplicacao: "manutencao_corretiva", area_m2: null })]} />);
    expect(screen.getByText("Em aberto")).toBeInTheDocument();
    expect(screen.getByText("em aberto")).toBeInTheDocument();
    expect(screen.queryByText("Reprovado")).toBeNull();
  });

  it("T-272 F8: coluna 'Período' mostra mês e número do período ligado", () => {
    render(
      <AplicacaoListagem
        rows={[buildRow({ periodo: { id: "p1", numero: 2, mes_referencia: "2026-07-01" } })]}
      />
    );
    expect(screen.getByText("Período")).toBeInTheDocument();
    expect(screen.getByText("07/2026 · nº 2")).toBeInTheDocument();
    expect(screen.queryByText("sem período")).toBeNull();
  });

  it("T-272 F8: aplicação sem período mostra o selo 'sem período'", () => {
    render(<AplicacaoListagem rows={[buildRow({ periodo: null })]} />);
    expect(screen.getByText("sem período")).toBeInTheDocument();
  });

  it("exibe '—' para lote e usina quando null", () => {
    render(
      <AplicacaoListagem
        rows={[buildRow({ lote_ticket: null, usina_nome: null })]}
      />
    );
    const table = screen.getByTestId("aplicacao-listagem");
    expect(within(table).getAllByText("—").length).toBeGreaterThanOrEqual(2);
  });

  it("exibe ticket de lote quando preenchido", () => {
    render(
      <AplicacaoListagem
        rows={[buildRow({ lote_ticket: "L-2026-001" })]}
      />
    );
    expect(screen.getByText("L-2026-001")).toBeInTheDocument();
  });

  it("exibe empty state quando rows=[]", () => {
    render(<AplicacaoListagem rows={[]} />);
    expect(
      screen.getByText(/Nenhuma aplicação cadastrada/)
    ).toBeInTheDocument();
  });
});
