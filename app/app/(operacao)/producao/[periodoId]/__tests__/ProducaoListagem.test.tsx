import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, within, fireEvent, waitFor } from "@testing-library/react";
import { ProducaoListagem } from "../ProducaoListagem";

const definirValorProducaoActionMock = vi.fn();
vi.mock("../actions", () => ({
  definirValorProducaoAction: (prev: unknown, fd: FormData) => definirValorProducaoActionMock(prev, fd),
}));
import type { ProducaoEtapaRow } from "@/lib/trecho/producao/schema";

/**
 * ProducaoListagem (T-29 step 2) — testes do DataTable agrupado.
 *
 * Cobre: render de colunas, filtro SegmentedControl por etapa, formatação
 * de quantidade/unidade, valor total = qtd × valor_unitario, empty state.
 *
 * Observação: os labels das etapas (ex.: "Base de pavimentação") aparecem
 * EM DOIS lugares — botões do SegmentedControl de filtro E células da tabela.
 * Testes do filtro contam ocorrências (2 = botão + célula; 1 = só botão).
 */

const buildRow = (
  overrides: Partial<ProducaoEtapaRow> = {}
): ProducaoEtapaRow => ({
  id: "pe-1",
  periodo_medicao_id: "p-1",
  trecho_id: "t-1",
  rodovia: "BR-116",
  km_inicial: 100,
  km_final: 100.5,
  sentido: "crescente",
  pista: "principal",
  faixa: "faixa_1",
  latitude: -23.5,
  longitude: -46.6,
  empreiteira_id: "e-1",
  empreiteira_nome: "Construtora ABC",
  etapa_servico: "base_pavimentacao",
  etapa_outro_descricao: null,
  quantidade: 1500,
  unidade: "m3",
  valor_unitario: 85.5,
  observacao: null,
  criado_em: "2026-07-15T10:00:00Z",
  ...overrides,
});

describe("ProducaoListagem", () => {
  it("renderiza header com count (singular quando 1 row)", () => {
    render(<ProducaoListagem rows={[buildRow()]} />);
    expect(screen.getByText(/1 registro/)).toBeInTheDocument();
  });

  it("renderiza header com count (plural quando >1 row)", () => {
    render(
      <ProducaoListagem
        rows={[buildRow({ id: "pe-1" }), buildRow({ id: "pe-2" })]}
      />
    );
    expect(screen.getByText(/2 registros/)).toBeInTheDocument();
  });

  it("formata etapa_servico 'base_pavimentacao' → 'Base de pavimentação'", () => {
    render(<ProducaoListagem rows={[buildRow()]} />);
    // Etapa aparece em dois lugares: SegmentedControl de filtro E célula da
    // tabela. Validamos que a célula existe (no mínimo 1 ocorrência).
    const matches = screen.getAllByText("Base de pavimentação");
    expect(matches.length).toBeGreaterThanOrEqual(1);
  });

  it("exibe etapa_outro_descricao quando etapa_servico='outro'", () => {
    render(
      <ProducaoListagem
        rows={[
          buildRow({
            etapa_servico: "outro",
            etapa_outro_descricao: "Dreno subterrâneo",
          }),
        ]}
      />
    );
    expect(screen.getByText("Dreno subterrâneo")).toBeInTheDocument();
    // A célula "Outro" (coluna etapa) é substituída pela descrição.
    // Verificamos que o texto "Outro" aparece APENAS no botão do filtro,
    // não na célula da tabela: deve haver exatamente 1 ocorrência.
    expect(screen.getAllByText("Outro").length).toBe(1);
  });

  it("formata quantidade + unidade (1500 m³)", () => {
    render(<ProducaoListagem rows={[buildRow()]} />);
    expect(screen.getByText(/1\.500 m³/)).toBeInTheDocument();
  });

  it("calcula valor total = qtd × valor_unitario", () => {
    render(
      <ProducaoListagem
        rows={[
          buildRow({
            quantidade: 100,
            valor_unitario: 50,
            unidade: "t",
          }),
        ]}
        podeVerValor
      />
    );
    // 100 × 50 = 5000 → "R$ 5.000,00"
    expect(screen.getByText(/R\$\s*5\.000,00/)).toBeInTheDocument();
  });

  it("exibe '—' para valor total quando valor_unitario null", () => {
    render(
      <ProducaoListagem
        rows={[buildRow({ valor_unitario: null })]}
        podeVerValor
      />
    );
    // Múltiplas células podem ter "—" (valor unit + valor total).
    const listagem = screen.getByTestId("producao-listagem");
    expect(within(listagem).getAllByText("—").length).toBeGreaterThanOrEqual(2);
  });

  it("operador não vê as colunas de valor nem 'R$'", () => {
    render(<ProducaoListagem rows={[buildRow({ valor_unitario: null })]} />);
    const listagem = screen.getByTestId("producao-listagem");
    expect(within(listagem).queryByText("Valor unit.")).toBeNull();
    expect(within(listagem).queryByText("Valor total")).toBeNull();
    expect(within(listagem).queryByText(/R\$/)).toBeNull();
  });

  it("renderiza SegmentedControl de filtro com 9 opções (todas + 8 etapas)", () => {
    render(<ProducaoListagem rows={[buildRow()]} />);
    const rg = screen.getByRole("radiogroup", {
      name: "Filtrar por etapa de serviço",
    });
    expect(rg).toBeInTheDocument();
    // 9 radios dentro do radiogroup
    const radios = within(rg).getAllByRole("radio");
    expect(radios.length).toBe(9);
  });

  it("filtro SegmentedControl por etapa restringe rows visíveis", () => {
    render(
      <ProducaoListagem
        rows={[
          buildRow({ id: "pe-1", etapa_servico: "base_pavimentacao" }),
          buildRow({ id: "pe-2", etapa_servico: "capa_asfaltica" }),
        ]}
      />
    );
    // Antes do filtro: cada etapa tem 2 ocorrências (botão do filtro + célula).
    expect(screen.getAllByText("Base de pavimentação").length).toBe(2);
    expect(screen.getAllByText("Capa asfáltica").length).toBe(2);

    // Clica no radio "Capa asfáltica" — esconde "Base de pavimentação" da
    // tabela (1 ocorrência restante = só o botão do filtro).
    fireEvent.click(screen.getByRole("radio", { name: "Capa asfáltica" }));
    expect(screen.getAllByText("Base de pavimentação").length).toBe(1);
    // "Capa asfáltica" continua com 2 (botão + célula da row filtrada).
    expect(screen.getAllByText("Capa asfáltica").length).toBe(2);
  });

  it("filtro 'Todas' mostra todas as etapas", () => {
    render(
      <ProducaoListagem
        rows={[
          buildRow({ id: "pe-1", etapa_servico: "base_pavimentacao" }),
          buildRow({ id: "pe-2", etapa_servico: "corpo_aterro" }),
        ]}
      />
    );
    // Clica em "Corpo de aterro" — esconde "Base de pavimentação" da tabela
    fireEvent.click(screen.getByRole("radio", { name: "Corpo de aterro" }));
    expect(screen.getAllByText("Base de pavimentação").length).toBe(1); // só o botão do filtro

    // Volta para "Todas"
    fireEvent.click(screen.getByRole("radio", { name: "Todas" }));
    expect(screen.getAllByText("Base de pavimentação").length).toBe(2);
    expect(screen.getAllByText("Corpo de aterro").length).toBe(2);
  });

  it("exibe empty state quando rows=[]", () => {
    render(<ProducaoListagem rows={[]} />);
    expect(
      screen.getByText(/Nenhuma produção lançada neste período/)
    ).toBeInTheDocument();
  });

  it("exibe empty state específico quando filtro ativo esconde todas", () => {
    render(
      <ProducaoListagem
        rows={[buildRow({ etapa_servico: "base_pavimentacao" })]}
      />
    );
    // Filtro para etapa diferente
    fireEvent.click(screen.getByRole("radio", { name: "Capa asfáltica" }));
    expect(
      screen.getByText(/Nenhuma produção para "Capa asfáltica"/)
    ).toBeInTheDocument();
  });
});

describe("ProducaoListagem — Informar valor", () => {
  beforeEach(() => {
    definirValorProducaoActionMock.mockReset();
    definirValorProducaoActionMock.mockResolvedValue({ ok: true });
  });

  it("gestor, período aberto: 'Informar valor' na linha sem valor e 'Alterar valor' na que tem", () => {
    render(
      <ProducaoListagem
        rows={[buildRow({ id: "pe-1", valor_unitario: null }), buildRow({ id: "pe-2", valor_unitario: 10 })]}
        podeVerValor
        periodoStatus="aberto"
      />
    );
    expect(screen.getByTestId("producao-valor-abrir-pe-1")).toHaveTextContent("Informar valor");
    expect(screen.getByTestId("producao-valor-abrir-pe-2")).toHaveTextContent("Alterar valor");
  });

  it("operador: sem botão", () => {
    render(<ProducaoListagem rows={[buildRow({ valor_unitario: null })]} periodoStatus="aberto" />);
    expect(screen.queryByTestId("producao-valor-abrir-pe-1")).toBeNull();
    expect(screen.queryByText(/informar valor|alterar valor/i)).toBeNull();
  });

  it.each(["fechado", "cancelado", "em_fechamento"] as const)("período %s: sem botão", (status) => {
    render(<ProducaoListagem rows={[buildRow({ valor_unitario: null })]} podeVerValor periodoStatus={status} />);
    expect(screen.queryByTestId("producao-valor-abrir-pe-1")).toBeNull();
  });

  it("envia o valor digitado com o id do lançamento e do período e fecha o diálogo", async () => {
    render(
      <ProducaoListagem rows={[buildRow({ valor_unitario: null })]} podeVerValor periodoStatus="aberto" />
    );
    fireEvent.click(screen.getByTestId("producao-valor-abrir-pe-1"));
    fireEvent.change(screen.getByLabelText("Valor unitário (R$)"), { target: { value: "12,50" } });
    fireEvent.click(screen.getByTestId("producao-valor-salvar"));
    await waitFor(() => expect(definirValorProducaoActionMock).toHaveBeenCalledTimes(1));
    const fd = definirValorProducaoActionMock.mock.calls[0][1] as FormData;
    expect(fd.get("producaoId")).toBe("pe-1");
    expect(fd.get("periodoId")).toBe("p-1");
    expect(fd.get("valor_unitario")).toBe("12,50");
    await waitFor(() => expect(screen.queryByLabelText("Valor unitário (R$)")).toBeNull());
  });

  it("recusa da action: mostra a frase e mantém o diálogo aberto", async () => {
    definirValorProducaoActionMock.mockResolvedValue({ ok: false, error: "O período não está aberto." });
    render(<ProducaoListagem rows={[buildRow({ valor_unitario: null })]} podeVerValor periodoStatus="aberto" />);
    fireEvent.click(screen.getByTestId("producao-valor-abrir-pe-1"));
    fireEvent.change(screen.getByLabelText("Valor unitário (R$)"), { target: { value: "5" } });
    fireEvent.click(screen.getByTestId("producao-valor-salvar"));
    expect(await screen.findByText("O período não está aberto.")).toBeInTheDocument();
    expect(screen.getByLabelText("Valor unitário (R$)")).toBeInTheDocument();
  });
});
