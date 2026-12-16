/**
 * Limite não configurado nunca aparece como conformidade (FE36, umidade do agregado).
 * Sem limite (ausente ou o "sem limite" de 100 %): célula de status mostra o StatusBadge neutro
 * "Limite não configurado"; com limite configurado volta o valor 1/0.
 */
import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { GradeTableLogRows } from "../GradeTableLogRows";
import { FE36_UMIDADE } from "@/lib/domain/ficha_catalogo/FE36_umidade";

const campo = FE36_UMIDADE.resultado_bruto.find((c) => c.tipo === "table_log_rows")!;
const linha = { massa_capsula_g: 100, massa_umida_g: 300, massa_seca_g: 250 };

function renderiza(ctx: Record<string, unknown>) {
  return render(
    <GradeTableLogRows
      campo={campo}
      value={[linha]}
      severidade={null}
      isReadOnly
      atributosContext={ctx}
      onChange={() => {}}
    />
  );
}

const celula = () => screen.getByTestId("grade-table-log-rows-cell-determinacoes-0-umidade_status");

describe("GradeTableLogRows — status contra limite ausente", () => {
  it("sem limite configurado: badge neutro 'Limite não configurado', sem 1 nem 'Conforme'", () => {
    renderiza({ tipo_material: "agregado_graudo", lim_umid_agr_graudo_max_pct: 100 });
    expect(celula()).toHaveTextContent("Limite não configurado");
    expect(celula().querySelector("[data-tone='neutral']")).not.toBeNull();
    expect(celula()).not.toHaveTextContent(/conforme$/i);
    expect(celula().textContent).not.toMatch(/\b1\b/);
  });

  it("limite ausente do contexto: mesmo badge neutro", () => {
    renderiza({ tipo_material: "agregado_miudo" });
    expect(celula()).toHaveTextContent("Limite não configurado");
  });

  it("limite configurado: segue mostrando o valor do status e sem badge", () => {
    renderiza({ tipo_material: "agregado_graudo", lim_umid_agr_graudo_max_pct: 3 });
    expect(celula()).not.toHaveTextContent("Limite não configurado");
    expect(celula().textContent).toBe("0"); // 33,3 % > 3 %
  });

  it("solo: sem status e sem aviso de limite", () => {
    renderiza({ tipo_material: "solo" });
    expect(celula().textContent).toBe("—");
  });
});
