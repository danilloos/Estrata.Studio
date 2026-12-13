import { describe, it, expect } from "vitest";
import { resolverFeHabilitada, FE_HABILITADA_INPUT_SCHEMA } from "../schema";

describe("resolverFeHabilitada — cascata tenant→obra (opt-out)", () => {
  it("sem nenhuma linha configurada → habilitada (default true)", () => {
    expect(resolverFeHabilitada("FE20", [], "obra-1")).toBe(true);
  });

  it("default do tenant desliga a FE pra toda obra sem override", () => {
    const rows = [{ fe_code: "FE07", obra_id: null, habilitada: false }];
    expect(resolverFeHabilitada("FE07", rows, "obra-1")).toBe(false);
    expect(resolverFeHabilitada("FE07", rows, "obra-2")).toBe(false);
  });

  it("override da obra religa o que o tenant desligou", () => {
    const rows = [
      { fe_code: "FE07", obra_id: null, habilitada: false },
      { fe_code: "FE07", obra_id: "obra-1", habilitada: true },
    ];
    expect(resolverFeHabilitada("FE07", rows, "obra-1")).toBe(true);
    expect(resolverFeHabilitada("FE07", rows, "obra-2")).toBe(false);
  });

  it("override da obra desliga o que o tenant deixou ligado (default true implícito)", () => {
    const rows = [{ fe_code: "FE20", obra_id: "obra-1", habilitada: false }];
    expect(resolverFeHabilitada("FE20", rows, "obra-1")).toBe(false);
    expect(resolverFeHabilitada("FE20", rows, "obra-2")).toBe(true);
  });

  it("obraId null (sem obra ativa) só enxerga o default do tenant, nunca override", () => {
    const rows = [
      { fe_code: "FE20", obra_id: null, habilitada: false },
      { fe_code: "FE20", obra_id: "obra-1", habilitada: true },
    ];
    expect(resolverFeHabilitada("FE20", rows, null)).toBe(false);
  });
});

describe("FE_HABILITADA_INPUT_SCHEMA", () => {
  it("aceita obraId null (default do tenant)", () => {
    const r = FE_HABILITADA_INPUT_SCHEMA.safeParse({
      obraId: null,
      feCode: "FE20",
      habilitada: false,
    });
    expect(r.success).toBe(true);
  });

  it("rejeita fe_code fora do formato FE##", () => {
    const r = FE_HABILITADA_INPUT_SCHEMA.safeParse({
      obraId: null,
      feCode: "FE1",
      habilitada: true,
    });
    expect(r.success).toBe(false);
  });

  it("rejeita obraId que não é uuid", () => {
    const r = FE_HABILITADA_INPUT_SCHEMA.safeParse({
      obraId: "not-a-uuid",
      feCode: "FE20",
      habilitada: true,
    });
    expect(r.success).toBe(false);
  });
});
