import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { RecebidoDepoisDaParada } from "../RecebidoDepoisDaParada";

describe("RecebidoDepoisDaParada (DECISÃO-527 item 19)", () => {
  it("diz a hora do lançamento, a da parada e a do recebimento", () => {
    render(<RecebidoDepoisDaParada atraso={{ registradoEm: "2026-12-30T13:05:00Z", paradaEm: "2026-12-30T18:00:00Z", recebidoEm: "2026-12-31T11:30:00Z" }} />);
    const aviso = screen.getByTestId("recebido-depois-da-parada");
    for (const hora of [/10:05/, /15:00/, /08:30/]) expect(aviso).toHaveTextContent(hora);
  });

  it("sem atraso, nada aparece", () => {
    const { container } = render(<RecebidoDepoisDaParada atraso={null} />);
    expect(container).toBeEmptyDOMElement();
  });
});
