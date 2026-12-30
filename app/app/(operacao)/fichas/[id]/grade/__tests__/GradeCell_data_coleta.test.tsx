import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen } from "@testing-library/react";
import { GradeCell } from "../GradeCell";
import type { Campo } from "@/lib/domain/ficha_catalogo/_types";

const CAMPO: Campo = { name: "data_coleta", label: "Data da coleta", tipo: "date", required: true };
const OUTRO: Campo = { name: "data_amostragem", label: "Data da amostragem", tipo: "date", required: false };

function celula(campo: Campo, value: string) {
  return render(
    <GradeCell campo={campo} value={value} isReadOnly={false} isCurrent={false} isEditing={false}
      severidade={null} onChange={() => {}} onStartEdit={() => {}} />
  );
}

describe("GradeCell — data da coleta", () => {
  beforeEach(() => vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-16T15:00:00Z") }));
  afterEach(() => vi.useRealTimers());

  it("hoje: sem mensagem", () => {
    celula(CAMPO, "2026-12-16");
    expect(screen.queryByTestId("data-coleta-aviso")).toBeNull();
  });

  it("mais de 60 dias: alerta, o campo continua editável", () => {
    celula(CAMPO, "2026-10-16");
    expect(screen.getByTestId("data-coleta-aviso").textContent).toMatch(/mais de 60 dias/);
    expect(screen.getByTestId("grade-cell-data_coleta")).not.toBeDisabled();
  });

  it("depois de hoje: erro com frase clara", () => {
    celula(CAMPO, "2026-12-17");
    const m = screen.getByTestId("data-coleta-aviso");
    expect(m.textContent).toMatch(/depois de hoje/);
    expect(m.getAttribute("role")).toBe("alert");
  });

  it("outro campo de data não recebe a regra", () => {
    celula(OUTRO, "2026-12-30");
    expect(screen.queryByTestId("data-coleta-aviso")).toBeNull();
  });
});
