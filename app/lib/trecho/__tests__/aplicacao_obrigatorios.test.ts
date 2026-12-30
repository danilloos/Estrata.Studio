import { describe, it, expect } from "vitest";
import { APLICACAO_FORM_SCHEMA } from "../aplicacao/schema";

/** D-03a: campo numérico obrigatório vazio não pode mostrar "Required" em inglês. */
describe("APLICACAO_FORM_SCHEMA: obrigatórios numéricos em português", () => {
  it.each([
    ["espessura_mm", "Espessura é obrigatória"],
    ["area_m2", "Área é obrigatória"],
    ["quantidade_t", "Quantidade é obrigatória"],
  ])("%s ausente → %s", (campo, msg) => {
    const r = APLICACAO_FORM_SCHEMA.safeParse({});
    expect(r.success).toBe(false);
    if (r.success) return;
    const msgs = r.error.issues.filter((i) => i.path[0] === campo).map((i) => i.message);
    expect(msgs).toEqual([msg]);
  });
});
