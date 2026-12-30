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

describe("GradeTableLogRows — 1e+23 e indicador de obrigatória", () => {
  it("valor 1e+23 continua visível no campo (não some) e mostra o erro", () => {
    const input = montar(1e23) as HTMLInputElement;
    expect(input.value).toBe("1e+23");
    expect(screen.getByRole("alert").textContent).toContain("Valor impossível para temperatura");
  });

  it("decimal fica legível no campo numérico (63.5, formato que o navegador aceita)", () => {
    const input = montar(63.5) as HTMLInputElement;
    expect(input.value).toBe("63.5");
  });

  it("tabela obrigatória para validar leva * e a dica no título; a opcional não", () => {
    const render1 = (required: boolean) => {
      document.body.innerHTML = "";
      render(
        <GradeTableLogRows
          campo={{ ...campo, required }}
          value={[]}
          severidade={null}
          isReadOnly={false}
          atributosContext={{}}
          onChange={() => {}}
        />
      );
    };
    render1(true);
    const titulo = screen.getByTestId("grade-table-log-rows-titulo-registros");
    expect(titulo.textContent).toContain("*");
    expect(titulo.textContent).toContain("obrigatória para validar");
    render1(false);
    const t2 = screen.getByTestId("grade-table-log-rows-titulo-registros");
    expect(t2.textContent).not.toContain("*");
    expect(t2.textContent).not.toContain("obrigatória para validar");
  });
});
