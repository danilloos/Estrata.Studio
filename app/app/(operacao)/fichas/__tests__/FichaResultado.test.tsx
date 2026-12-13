/**
 * ResultadoDinamico — campo `oculto` é dado do sistema e não vira input (T-227 S3b, DECISÃO-58).
 */
import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { ResultadoDinamico } from "../FichaResultado";
import { FE17_CAP_50_70 } from "@/lib/domain/ficha_catalogo/FE17_cap_50_70";

describe("ResultadoDinamico — campo oculto", () => {
  const spec = {
    ...FE17_CAP_50_70,
    atributos: [
      ...FE17_CAP_50_70.atributos,
      { name: "ref_sistema", label: "Referência do sistema (ID)", tipo: "text" as const, required: false, oculto: true },
    ],
  };

  it("não desenha o campo oculto, nem mostra o UUID gravado nele", () => {
    const uuid = "9f1c2d3e-aaaa-4bbb-8ccc-0123456789ab";
    const { container } = render(
      <ResultadoDinamico
        spec={spec}
        atributos={{ ref_sistema: uuid }}
        setAtributos={() => {}}
        resultadoBruto={{}}
        setResultadoBruto={() => {}}
      />
    );
    expect(screen.queryByText(/Referência do sistema/)).toBeNull();
    expect(container.innerHTML).not.toContain(uuid);
    expect(screen.getByTestId("ficha-resultado-dinamico")).toBeTruthy();
  });
});
