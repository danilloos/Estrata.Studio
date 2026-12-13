import { describe, it, expect } from "vitest";
import { resolverGateEfetivo, GATE_REGRA_INPUT_SCHEMA, GATE_DEFAULTS } from "../schema";

describe("resolverGateEfetivo — cascata tenant→obra", () => {
  it("sem nenhuma linha configurada → default hardcoded do domínio", () => {
    expect(resolverGateEfetivo("validar_ficha", [], "obra-1")).toEqual({
      exigeGestor: true,
      exigeJustificativa: true,
    });
    expect(resolverGateEfetivo("bloquear_lote", [], "obra-1")).toEqual({
      exigeGestor: false,
      exigeJustificativa: true,
    });
    expect(resolverGateEfetivo("aprovar_dosagem", [], "obra-1")).toEqual({
      exigeGestor: true,
      exigeJustificativa: false,
    });
  });

  it("default do tenant vale pra toda obra sem override", () => {
    const rows = [
      { gate_code: "bloquear_lote" as const, obra_id: null, exige_gestor: true, exige_justificativa: true },
    ];
    expect(resolverGateEfetivo("bloquear_lote", rows, "obra-1")).toEqual({
      exigeGestor: true,
      exigeJustificativa: true,
    });
    expect(resolverGateEfetivo("bloquear_lote", rows, "obra-2")).toEqual({
      exigeGestor: true,
      exigeJustificativa: true,
    });
  });

  it("override da obra vence o default do tenant", () => {
    const rows = [
      { gate_code: "aprovar_dosagem" as const, obra_id: null, exige_gestor: true, exige_justificativa: false },
      { gate_code: "aprovar_dosagem" as const, obra_id: "obra-1", exige_gestor: false, exige_justificativa: true },
    ];
    expect(resolverGateEfetivo("aprovar_dosagem", rows, "obra-1")).toEqual({
      exigeGestor: false,
      exigeJustificativa: true,
    });
    expect(resolverGateEfetivo("aprovar_dosagem", rows, "obra-2")).toEqual({
      exigeGestor: true,
      exigeJustificativa: false,
    });
  });

  it("obraId null (sem obra ativa) só enxerga o default do tenant", () => {
    const rows = [
      { gate_code: "bloquear_lote" as const, obra_id: null, exige_gestor: false, exige_justificativa: true },
      { gate_code: "bloquear_lote" as const, obra_id: "obra-1", exige_gestor: true, exige_justificativa: true },
    ];
    expect(resolverGateEfetivo("bloquear_lote", rows, null)).toEqual({
      exigeGestor: false,
      exigeJustificativa: true,
    });
  });
});

describe("GATE_DEFAULTS.gestorConfiguravel", () => {
  it("validar_ficha e fechar_periodo não são configuráveis (piso de RLS)", () => {
    expect(GATE_DEFAULTS.validar_ficha.gestorConfiguravel).toBe(false);
    expect(GATE_DEFAULTS.fechar_periodo.gestorConfiguravel).toBe(false);
  });

  it("bloquear_lote é configurável (sem piso de RLS)", () => {
    expect(GATE_DEFAULTS.bloquear_lote.gestorConfiguravel).toBe(true);
  });

  it("aprovar_dosagem não é configurável: trigger do banco exige o admin do cliente (0161, DECISÃO-112)", () => {
    expect(GATE_DEFAULTS.aprovar_dosagem.gestorConfiguravel).toBe(false);
    expect(GATE_DEFAULTS.aprovar_dosagem.exigeGestor).toBe(true);
  });
});

describe("GATE_REGRA_INPUT_SCHEMA", () => {
  it("aceita obraId null e gateCode válido", () => {
    const r = GATE_REGRA_INPUT_SCHEMA.safeParse({
      obraId: null,
      gateCode: "bloquear_lote",
      exigeGestor: true,
      exigeJustificativa: true,
    });
    expect(r.success).toBe(true);
  });

  it("rejeita gateCode fora do catálogo fechado", () => {
    const r = GATE_REGRA_INPUT_SCHEMA.safeParse({
      obraId: null,
      gateCode: "bloquear_tudo",
      exigeGestor: true,
      exigeJustificativa: true,
    });
    expect(r.success).toBe(false);
  });
});
