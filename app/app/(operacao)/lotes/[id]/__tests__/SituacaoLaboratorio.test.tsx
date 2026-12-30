import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { SituacaoLaboratorio } from "../SituacaoLaboratorio";

/** Fiscal da usina: só a situação do laboratório, com palavra e ícone; sem número, sem ensaio, sem link. */
describe("SituacaoLaboratorio", () => {
  it.each([
    ["aprovado", "Aprovado", "aprovado"],
    ["reprovado", "Reprovado", "reprovado"],
    ["aguardando", "Aguardando laboratório", "pendente"],
  ] as const)("%s mostra '%s' no StatusBadge", (situacao, texto, badge) => {
    render(<SituacaoLaboratorio situacao={situacao} />);
    const bloco = screen.getByTestId("lote-situacao-laboratorio");
    expect(bloco).toHaveAttribute("data-situacao", situacao);
    expect(bloco).toHaveTextContent("Laboratório");
    expect(bloco).toHaveTextContent(texto);
    expect(bloco.querySelector(`[data-status="${badge}"]`)).not.toBeNull();
  });

  it("não mostra número, nome de ensaio nem link", () => {
    render(<SituacaoLaboratorio situacao="reprovado" />);
    const bloco = screen.getByTestId("lote-situacao-laboratorio");
    expect(bloco.textContent ?? "").not.toMatch(/\d/);
    expect(bloco.textContent ?? "").not.toMatch(/FE\d|teor|espessura|m[eé]dia/i);
    expect(bloco.querySelector("a")).toBeNull();
  });
});
