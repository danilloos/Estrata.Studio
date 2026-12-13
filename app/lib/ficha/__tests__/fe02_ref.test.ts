import { describe, it, expect } from "vitest";
import { aplicarFe02Ref, valoresDaOpcaoFe02 } from "../fe02_ref";

const A = { densSecaMax: 1.95, umidadeOtima: 11.2 };
const B = { densSecaMax: 2.01, umidadeOtima: null };

describe("valoresDaOpcaoFe02", () => {
  it("saída nula não entra", () => {
    expect(valoresDaOpcaoFe02(A)).toEqual({ dens_seca_max_ref: 1.95, umidade_otima_ref: 11.2 });
    expect(valoresDaOpcaoFe02(B)).toEqual({ dens_seca_max_ref: 2.01 });
    expect(valoresDaOpcaoFe02(undefined)).toEqual({});
  });
});

describe("aplicarFe02Ref (DECISÃO-58)", () => {
  it("trocar de FE02 substitui os dois valores juntos, sem misturar A com B", () => {
    const deA = aplicarFe02Ref({ x: 1 }, "a", A);
    expect(deA).toMatchObject({ x: 1, fe02_ref_id: "a", dens_seca_max_ref: 1.95, umidade_otima_ref: 11.2 });
    const deB = aplicarFe02Ref(deA, "b", B);
    expect(deB).toMatchObject({ fe02_ref_id: "b", dens_seca_max_ref: 2.01, umidade_otima_ref: null });
  });
  it("digitar manualmente solta a ligação e mantém os últimos valores", () => {
    const manual = aplicarFe02Ref({ fe02_ref_id: "a", dens_seca_max_ref: 1.95, umidade_otima_ref: 11.2 }, "", undefined);
    expect(manual).toEqual({ fe02_ref_id: null, dens_seca_max_ref: 1.95, umidade_otima_ref: 11.2 });
  });
  it("não muta o objeto de entrada", () => {
    const prev = { dens_seca_max_ref: 1 };
    aplicarFe02Ref(prev, "a", A);
    expect(prev).toEqual({ dens_seca_max_ref: 1 });
  });
});
