/**
 * Coluna numérica de registro com grupo de grandeza: valor impossível aparece como erro
 * (alert + aria-invalid), fora do usual como atenção (status), valor usual sem mensagem.
 */
import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { GradeTableLogRows } from "../GradeTableLogRows";
import type { Campo } from "@/lib/domain/ficha_catalogo/_types";

const campo: Campo = {
  name: "registros",
  label: "Registros",
  tipo: "table_log_rows",
  required: false,
  logRowsConfig: {
    maxLinhas: 5,
    colunas: [{ name: "temp", label: "Temperatura", tipo: "number", grandeza: "G-T-PROC" }],
  },
};

function montar(valor: number) {
  render(
    <GradeTableLogRows
      campo={campo}
      value={[{ temp: valor }]}
      severidade={null}
      isReadOnly={false}
      atributosContext={{}}
      onChange={() => {}}
    />
  );
  return screen.getByTestId("grade-table-log-rows-input-registros-0-temp");
}

describe("GradeTableLogRows — faixa da coluna", () => {
  it("temperatura de 1200 °C é impossível: erro anunciado e campo inválido", () => {
    const input = montar(1200);
    expect(screen.getByRole("alert").textContent).toContain("Valor impossível para temperatura");
    expect(input.getAttribute("aria-invalid")).toBe("true");
  });

  it("temperatura de 300 °C é fora do usual: atenção, sem invalidar", () => {
    const input = montar(300);
    expect(screen.getByRole("status").textContent).toContain("Fora do usual (0 a 250 °C)");
    expect(input.hasAttribute("aria-invalid")).toBe(false);
  });

  it("temperatura de 160 °C é usual: sem mensagem", () => {
    montar(160);
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.queryByRole("status")).toBeNull();
  });
});
