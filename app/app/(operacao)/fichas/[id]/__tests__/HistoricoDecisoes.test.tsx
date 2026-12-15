import { describe, it, expect } from "vitest";
import { render, screen, within } from "@testing-library/react";
import { HistoricoDecisoes } from "../HistoricoDecisoes";
import type { FichaDecisaoRow } from "@/lib/ficha/decisao";

function decisao(over: Partial<FichaDecisaoRow>): FichaDecisaoRow {
  return {
    id: "1",
    de_status: "em_ensaio",
    para_status: "reprovado",
    justificativa: "amostra fora da faixa",
    feito_por: "00000000-0000-0000-0000-0000000a0f03",
    feito_por_nome: "Gestor Fictício",
    origem: "usuario",
    feito_em: "2031-08-02T01:30:00Z",
    ...over,
  };
}

describe("HistoricoDecisoes", () => {
  it("mostra data e hora de Brasília, autor, situações e justificativa", () => {
    render(<HistoricoDecisoes decisoes={[decisao({})]} desde="2031-01-05T12:00:00Z" />);
    const item = screen.getByTestId("ficha-decisao-1");
    expect(within(item).getByText("01/08/2031 22:30")).toBeTruthy();
    expect(within(item).getByText(/Gestor Fictício/)).toBeTruthy();
    expect(within(item).getByText("Em ensaio")).toBeTruthy();
    expect(within(item).getByText("Reprovado")).toBeTruthy();
    expect(within(item).getByText(/amostra fora da faixa/)).toBeTruthy();
  });

  it("mantém a ordem recebida (cronológica)", () => {
    render(
      <HistoricoDecisoes
        decisoes={[
          decisao({ id: "a", feito_em: "2031-01-06T10:00:00Z" }),
          decisao({ id: "b", de_status: "reprovado", para_status: "repetido", feito_em: "2031-01-07T10:00:00Z" }),
        ]}
        desde={null}
      />,
    );
    const itens = screen.getAllByTestId(/^ficha-decisao-/);
    expect(itens.map((i) => i.getAttribute("data-testid"))).toEqual(["ficha-decisao-a", "ficha-decisao-b"]);
  });

  it("autor sem nome visível mostra rótulo neutro, nunca o id", () => {
    render(<HistoricoDecisoes decisoes={[decisao({ feito_por_nome: null })]} desde={null} />);
    const item = screen.getByTestId("ficha-decisao-1");
    expect(item.textContent).toContain("Usuário da obra");
    expect(item.textContent).not.toContain("0a0f03");
  });

  it("origem sistema mostra Sistema; sem justificativa não mostra texto de justificativa", () => {
    render(<HistoricoDecisoes decisoes={[decisao({ origem: "sistema", feito_por: null, feito_por_nome: null, justificativa: null })]} desde={null} />);
    const item = screen.getByTestId("ficha-decisao-1");
    expect(item.textContent).toContain("Sistema");
    expect(item.textContent).not.toContain("Justificativa");
  });

  it("texto livre sem espaço quebra a palavra (justificativa e nome do autor), sem rolagem horizontal", () => {
    const longo = "x".repeat(500);
    const longoNome = "n".repeat(300);
    render(<HistoricoDecisoes decisoes={[decisao({ justificativa: longo, feito_por_nome: longoNome })]} desde={null} />);
    const item = screen.getByTestId("ficha-decisao-1");
    const just = within(item).getByText(new RegExp(longo));
    expect(just.className).toContain("break-words");
    const autor = within(item).getByText(new RegExp(`· ${longoNome}`));
    expect(autor.className).toContain("break-words");
    expect(item.className).toContain("min-w-0");
  });

  it("estado vazio diz desde quando o registro existe", () => {
    render(<HistoricoDecisoes decisoes={[]} desde="2031-08-02T01:30:00Z" />);
    expect(screen.getByText("Nenhuma decisão registrada desde 01/08/2031.")).toBeTruthy();
  });

  it("estado vazio sem data não inventa uma", () => {
    render(<HistoricoDecisoes decisoes={[]} desde={null} />);
    expect(screen.getByText("Nenhuma decisão registrada ainda.")).toBeTruthy();
  });
});
