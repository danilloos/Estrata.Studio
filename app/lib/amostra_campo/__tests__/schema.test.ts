import { describe, expect, it } from "vitest";
import { recusaDaAmostra } from "../recusa";
import { AMOSTRA_SCHEMA, ENVIO_AMOSTRA_SCHEMA } from "../schema";

const LAB = "00000000-0000-4000-8000-0000000000a1";
const boa = { material: "mistura" as const, origem: "usina_caminhao", local: "Caminhão 3", massa: "12,5", colhidaEm: "2026-12-20T08:30", laboratorioId: LAB, ensaios: ["FE20"] };
const falha = (parte: object) => AMOSTRA_SCHEMA.safeParse({ ...boa, ...parte }).error?.issues.map((i) => i.path[0]);

describe("AMOSTRA_SCHEMA", () => {
  it("converte a massa e o horário de Brasília", () => {
    const v = AMOSTRA_SCHEMA.parse(boa);
    expect(v.massa).toBe(12.5);
    expect(new Date(v.colhidaEm).toISOString()).toBe("2026-12-20T11:30:00.000Z");
  });
  it("sem laboratório vira nulo (registro do próprio laboratório)", () => {
    expect(AMOSTRA_SCHEMA.parse({ ...boa, laboratorioId: "" }).laboratorioId).toBeNull();
  });
  it("recusa massa, data futura, origem e ensaio de outro material", () => {
    expect(falha({ massa: "0" })).toEqual(["massa"]);
    expect(falha({ massa: "1001" })).toEqual(["massa"]);
    expect(falha({ colhidaEm: "2099-01-01T08:00" })).toEqual(["colhidaEm"]);
    expect(falha({ origem: "jazida" })).toEqual(["origem"]);
    expect(falha({ ensaios: ["FE17"] })).toEqual(["ensaios"]);
    expect(falha({ ensaios: [] })).toEqual(["ensaios"]);
  });
});

describe("ENVIO_AMOSTRA_SCHEMA", () => {
  it("recusa data futura e envio vazio", () => {
    const r = ENVIO_AMOSTRA_SCHEMA.safeParse({ laboratorioId: LAB, data: "2099-01-01", transportadoPor: "Fulano", observacao: "", amostras: [] });
    expect(r.error?.issues.map((i) => i.path[0]).sort()).toEqual(["amostras", "data"]);
  });
});

describe("recusaDaAmostra", () => {
  it("repassa a frase do banco e esconde texto técnico", () => {
    expect(recusaDaAmostra({ code: "P0001", message: "Este envio já foi cancelado." })).toBe("Este envio já foi cancelado.");
    expect(recusaDaAmostra({ code: "P0001", message: 'relation "x" violates' })).not.toMatch(/relation/);
    expect(recusaDaAmostra({ code: "P0002", message: "nada" })).toMatch(/não encontrado/);
  });
});
