import { describe, it, expect, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { FiltrosMateriais, JAZIDA_STATUS_ROTULO, VALORES_PERMITIDOS } from "../FiltrosMateriais";
import { FILTRO_PONTOS_PADRAO, SEM_ANALISE } from "@/lib/domain/obra/pontos";
import { TIPOS_SONDAGEM } from "@/lib/domain/sondagem/nbr6484";

function setup() {
  const onChange = vi.fn();
  render(<FiltrosMateriais filtro={FILTRO_PONTOS_PADRAO} onChange={onChange} />);
  return onChange;
}

describe("FiltrosMateriais (T-212)", () => {
  it.each([
    ["Trado", { furoTipos: ["trado"] }],
    ["Conferida", { furoStatus: ["conferida"] }],
    ["Acervo DNIT (projetos)", { furoOrigens: ["acervo_dnit"] }],
    ["Sem análise", { jazidaStatus: [SEM_ANALISE] }],
    ["Alta", { jazidaConf: ["alta"] }],
  ])("marcar %s", (rotulo, esperado) => {
    const onChange = setup();
    fireEvent.click(screen.getByRole("checkbox", { name: rotulo }));
    expect(onChange).toHaveBeenCalledWith({ ...FILTRO_PONTOS_PADRAO, ...esperado });
  });
  it("valores permitidos vêm das constantes donas", () => {
    expect(VALORES_PERMITIDOS.furoTipos).toEqual([...TIPOS_SONDAGEM]);
    expect(VALORES_PERMITIDOS.jazidaStatus).toContain(SEM_ANALISE);
    expect(JAZIDA_STATUS_ROTULO[SEM_ANALISE]).toBe("Sem análise");
    expect(JAZIDA_STATUS_ROTULO.apta_para_pavimento).toBe("Apta para pavimento");
  });
});
