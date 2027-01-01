import { describe, expect, it } from "vitest";
import { hojeLocal } from "@/lib/domain/format";
import { densidadeDeHoje, DENSIDADE_OBRA_SCHEMA, type DensidadeMedida } from "../schema";

const base = { material_id: "11111111-1111-4111-8111-111111111111", estado: "solto", valor_t_m3: 1.52, data: "2026-12-30", metodo: "balança e caçamba", observacao: "" };
const erroDe = (over: object) => DENSIDADE_OBRA_SCHEMA.safeParse({ ...base, ...over }).error?.issues[0];

describe("DENSIDADE_OBRA_SCHEMA", () => {
  it("aceita a medição de hoje", () => {
    expect(DENSIDADE_OBRA_SCHEMA.safeParse({ ...base, data: hojeLocal() }).success).toBe(true);
  });

  it("recusa data no futuro, valor em kg/m³, estado inexistente e método vazio", () => {
    expect(erroDe({ data: "2999-01-01" })?.path).toEqual(["data"]);
    expect(erroDe({ valor_t_m3: 1520 })?.message).toContain("t/m³");
    expect(erroDe({ valor_t_m3: 0 })?.path).toEqual(["valor_t_m3"]);
    expect(erroDe({ estado: "empolado" })?.path).toEqual(["estado"]);
    expect(erroDe({ metodo: "  " })?.path).toEqual(["metodo"]);
  });
});

describe("densidadeDeHoje", () => {
  const medida = (over: Partial<DensidadeMedida>): DensidadeMedida => ({ id: "m", estado: "solto", valor: 1.6, data: "2026-12-30", metodo: "x", observacao: null, criado_por: null, cancelado_em: null, cancelamento_motivo: null, ...over });
  const referencias = [{ estado: "solto" as const, valor: 1.5, minimo: null, maximo: null, fonte: null, fonte_url: null, observacao: null }];

  it("usa a literatura até existir medição em vigor", () => {
    expect(densidadeDeHoje({ referencias, medidas: [] }, "solto")).toEqual({ valor: 1.5, origem: "literatura" });
    expect(densidadeDeHoje({ referencias, medidas: [medida({ cancelado_em: "2027-01-01T00:00:00Z" })] }, "solto")).toEqual({ valor: 1.5, origem: "literatura" });
  });

  it("usa a medição mais nova que não foi cancelada", () => {
    const medidas = [medida({ valor: 1.7, cancelado_em: "2027-01-01T00:00:00Z" }), medida({ valor: 1.62 }), medida({ valor: 1.4 })];
    expect(densidadeDeHoje({ referencias, medidas }, "solto")).toEqual({ valor: 1.62, origem: "campo" });
  });

  it("estado sem nenhum valor não inventa número", () => {
    expect(densidadeDeHoje({ referencias, medidas: [] }, "graos")).toBeNull();
  });
});
