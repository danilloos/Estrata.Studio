import { describe, expect, it } from "vitest";
import { render, screen, within } from "@testing-library/react";
import { IndicadoresNc } from "../IndicadoresNc";
import type { NcIndicadores } from "@/lib/qualidade/queries";

const BASE: NcIndicadores = {
  abertas_mes: 14,
  canceladas_mes: 1,
  categorias: { duplicada: 1 },
  dias_ate_cancelar: 3.5,
  encerradas: 40,
  encerradas_voltaram: 2,
  canceladas: 5,
  canceladas_voltaram: 1,
  contestacoes: 4,
  contestacoes_no_prazo: 3,
  contestacoes_esperando: 2,
};
const texto = (rotulo: string) => document.querySelector(`[data-label="${rotulo}"]`)?.textContent ?? "";

describe("IndicadoresNc", () => {
  it("mostra a porcentagem e a contagem que a explica", () => {
    render(<IndicadoresNc data={BASE} mes="dezembro/2026" />);
    expect(texto("Canceladas no mês")).toMatch(/7,1%.*1 cancelada para 14 abertas/);
    expect(texto("Tempo até cancelar")).toMatch(/3,5.*dias, em média/);
    expect(texto("Encerradas que voltaram")).toMatch(/5%.*2 de 40/);
    expect(texto("Canceladas que voltaram")).toMatch(/20%.*1 de 5/);
    expect(texto("Contestações respondidas no prazo")).toMatch(/75%.*3 de 4, 2 esperando resposta/);
    expect(within(screen.getByTestId("nc-indicadores-categorias")).getByText("Duplicada")).toBeInTheDocument();
    expect(screen.getByText(/dezembro\/2026/)).toBeInTheDocument();
  });

  it("sem base de comparação: traço, nunca 0% nem divisão por zero", () => {
    render(
      <IndicadoresNc
        data={{
          ...BASE, abertas_mes: 0, canceladas_mes: 0, categorias: {}, dias_ate_cancelar: null, encerradas: 0, encerradas_voltaram: 0,
          canceladas: 0, canceladas_voltaram: 0, contestacoes: 0, contestacoes_no_prazo: 0, contestacoes_esperando: 0,
        }}
        mes="dezembro/2026"
      />
    );
    expect(document.body.textContent).not.toMatch(/NaN|Infinity|0%/);
    expect(texto("Tempo até cancelar")).toContain("nenhuma cancelada");
    expect(screen.getByTestId("nc-indicadores-categorias")).toHaveTextContent("Nenhuma cancelada no mês.");
  });

  it("categoria ausente e desconhecida saem por extenso", () => {
    render(<IndicadoresNc data={{ ...BASE, categorias: { sem_categoria: 2, limite_errado: 1 } }} mes="dezembro/2026" />);
    expect(screen.getByText("Sem categoria")).toBeInTheDocument();
    expect(screen.getByText("Limite errado")).toBeInTheDocument();
  });

  it("leitura falhou: avisa em vez de mostrar zero", () => {
    render(<IndicadoresNc data={null} mes="dezembro/2026" />);
    expect(screen.getByText("Não foi possível ler os indicadores agora. Recarregue a página.")).toBeInTheDocument();
    expect(document.querySelector("[data-kpi-card]")).toBeNull();
  });
});
