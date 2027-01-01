import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { AvisoObraParada } from "../AvisoObraParada";

describe("AvisoObraParada (DECISÃO-525 item 11)", () => {
  it.each([["pausado", /pausada/], ["encerrado", /encerrada/]] as const)("obra %s: diz que não aceita lançamento novo e quem reativa", (situacao, palavra) => {
    render(<AvisoObraParada situacao={situacao} />);
    const aviso = screen.getByRole("status");
    expect(aviso).toHaveTextContent(palavra);
    expect(aviso).toHaveTextContent(/não aceita lançamento novo/);
    expect(aviso).toHaveTextContent(/administrador da concessão/);
  });

  it.each([["ativo"], [null]] as const)("obra %s: nada aparece", (situacao) => {
    const { container } = render(<AvisoObraParada situacao={situacao} />);
    expect(container).toBeEmptyDOMElement();
  });
});
