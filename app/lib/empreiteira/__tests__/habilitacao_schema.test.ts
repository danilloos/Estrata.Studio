import { describe, it, expect } from "vitest";
import { HABILITACAO_FORM_SCHEMA } from "../habilitacao_schema";

const OBRA = "11111111-1111-4111-8111-111111111111";
const ok = { obra_id: OBRA, data_inicio: "2026-12-01" };

describe("HABILITACAO_FORM_SCHEMA", () => {
  it("início obrigatório; fim e contrato opcionais (vazio vira ausente)", () => {
    const r = HABILITACAO_FORM_SCHEMA.safeParse({ ...ok, data_fim: "", contrato_numero: "  " });
    expect(r.success).toBe(true);
    if (r.success) {
      expect(r.data.data_fim).toBeUndefined();
      expect(r.data.contrato_numero).toBeUndefined();
    }
    expect(HABILITACAO_FORM_SCHEMA.safeParse({ obra_id: OBRA, data_inicio: "" }).success).toBe(false);
  });
  it("aceita fim igual ou depois do início; recusa fim antes", () => {
    expect(HABILITACAO_FORM_SCHEMA.safeParse({ ...ok, data_fim: "2026-12-01" }).success).toBe(true);
    const r = HABILITACAO_FORM_SCHEMA.safeParse({ ...ok, data_fim: "2026-11-30" });
    expect(r.success).toBe(false);
    if (!r.success) expect(Object.keys(r.error.flatten().fieldErrors)).toContain("data_fim");
  });
  it("recusa data fora do formato AAAA-MM-DD e obra inválida", () => {
    expect(HABILITACAO_FORM_SCHEMA.safeParse({ ...ok, data_inicio: "01/12/2026" }).success).toBe(false);
    expect(HABILITACAO_FORM_SCHEMA.safeParse({ ...ok, data_inicio: "2026-02-31" }).success).toBe(false);
    expect(HABILITACAO_FORM_SCHEMA.safeParse({ ...ok, obra_id: "x" }).success).toBe(false);
  });
});
