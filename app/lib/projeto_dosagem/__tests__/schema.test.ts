import { describe, it, expect } from "vitest";
import {
  DOSAGEM_FORM_SCHEMA,
  COMPONENTE_SCHEMA,
  COMPONENTE_CLASSES,
  CLASSES_LIGANTE,
  MISTURA_TIPO_OPTIONS,
  somaPercentuais,
  teoresCalculados,
  buildComponentesInsert,
} from "../schema";

// --- Fixtures -------------------------------------------------------------

const LIGANTE_ID = "00000000-0000-0000-0000-0000000000a1";
const MATERIAL_ID = "00000000-0000-0000-0000-0000000000b2";
const ORIGEM_ID = "00000000-0000-0000-0000-0000000000c3";
const TENANT_ID = "00000000-0000-0000-0000-0000000000d4";
const DOSAGEM_ID = "00000000-0000-0000-0000-0000000000e5";

function compCap(overrides: Record<string, unknown> = {}) {
  return { classe: "CAP", ligante_id: LIGANTE_ID, percentual: 5.5, ...overrides };
}

function compAgregado(overrides: Record<string, unknown> = {}) {
  return { classe: "AGREGADO", material_petreo_id: MATERIAL_ID, percentual: 60, ...overrides };
}

function formValido(overrides: Record<string, unknown> = {}) {
  return {
    numero: "DOS-2026-001",
    tipo_ligante: "CAP 50/70",
    componentes: [compCap(), compAgregado()],
    ...overrides,
  };
}

// --- COMPONENTE_SCHEMA ----------------------------------------------------

describe("COMPONENTE_SCHEMA", () => {
  it("aceita componente CAP com ligante_id", () => {
    const r = COMPONENTE_SCHEMA.safeParse(compCap());
    expect(r.success).toBe(true);
  });

  it("aceita componente AGREGADO com material_petreo_id", () => {
    const r = COMPONENTE_SCHEMA.safeParse(compAgregado());
    expect(r.success).toBe(true);
  });

  it("rejeita CAP sem ligante_id — path componentes.N.ligante_id", () => {
    const r = COMPONENTE_SCHEMA.safeParse({ classe: "CAP", percentual: 5 });
    expect(r.success).toBe(false);
    if (!r.success) {
      const paths = r.error.issues.map((i) => i.path.join("."));
      expect(paths).toContain("ligante_id");
    }
  });

  it("rejeita CAP com material_petreo_id em vez de ligante", () => {
    const r = COMPONENTE_SCHEMA.safeParse({
      classe: "CAP",
      material_petreo_id: MATERIAL_ID,
      percentual: 5,
    });
    expect(r.success).toBe(false);
  });

  it("rejeita AGREGADO sem material_petreo_id", () => {
    const r = COMPONENTE_SCHEMA.safeParse({ classe: "AGREGADO", percentual: 60 });
    expect(r.success).toBe(false);
  });

  it("rejeita quando ambos ligante_id e material_petreo_id preenchidos (XOR)", () => {
    const r = COMPONENTE_SCHEMA.safeParse({
      classe: "AGREGADO",
      ligante_id: LIGANTE_ID,
      material_petreo_id: MATERIAL_ID,
      percentual: 60,
    });
    expect(r.success).toBe(false);
  });

  it("rejeita classe fora do enum", () => {
    const r = COMPONENTE_SCHEMA.safeParse(compAgregado({ classe: "PEDRA" }));
    expect(r.success).toBe(false);
  });

  it("rejeita percentual 0 (CHECK > 0)", () => {
    const r = COMPONENTE_SCHEMA.safeParse(compAgregado({ percentual: 0 }));
    expect(r.success).toBe(false);
  });

  it("rejeita percentual negativo", () => {
    const r = COMPONENTE_SCHEMA.safeParse(compAgregado({ percentual: -10 }));
    expect(r.success).toBe(false);
  });

  it("rejeita percentual > 100 (CHECK <= 100)", () => {
    const r = COMPONENTE_SCHEMA.safeParse(compAgregado({ percentual: 100.001 }));
    expect(r.success).toBe(false);
  });

  it("aceita percentual 100", () => {
    const r = COMPONENTE_SCHEMA.safeParse(compAgregado({ percentual: 100 }));
    expect(r.success).toBe(true);
  });

  it("normaliza id vazio para undefined (select não preenchido)", () => {
    const r = COMPONENTE_SCHEMA.safeParse({
      classe: "CAP",
      ligante_id: "",
      percentual: 5,
    });
    // inválido porque vazio → sem ligante; o "" não pode quebrar o uuid()
    expect(r.success).toBe(false);
  });
});

// --- DOSAGEM_FORM_SCHEMA --------------------------------------------------

describe("DOSAGEM_FORM_SCHEMA", () => {
  it("aceita mestre + 2 componentes", () => {
    const r = DOSAGEM_FORM_SCHEMA.safeParse(formValido());
    expect(r.success).toBe(true);
    if (r.success) {
      expect(r.data.ativo).toBe(true); // default
      expect(r.data.componentes).toHaveLength(2);
    }
  });

  it("rejeita numero ausente — path ['numero']", () => {
    const r = DOSAGEM_FORM_SCHEMA.safeParse(formValido({ numero: "" }));
    expect(r.success).toBe(false);
    if (!r.success) {
      expect(r.error.issues[0].path[0]).toBe("numero");
    }
  });

  it("rejeita tipo_ligante ausente", () => {
    const r = DOSAGEM_FORM_SCHEMA.safeParse(formValido({ tipo_ligante: "" }));
    expect(r.success).toBe(false);
  });

  it("rejeita componentes vazio — min(1)", () => {
    const r = DOSAGEM_FORM_SCHEMA.safeParse(formValido({ componentes: [] }));
    expect(r.success).toBe(false);
    if (!r.success) {
      const paths = r.error.issues.map((i) => i.path.join("."));
      expect(paths).toContain("componentes");
    }
  });

  it("erro de componente aninhado chega com path componentes.0.ligante_id", () => {
    const r = DOSAGEM_FORM_SCHEMA.safeParse(
      formValido({ componentes: [{ classe: "CAP", percentual: 5 }, compAgregado()] })
    );
    expect(r.success).toBe(false);
    if (!r.success) {
      const paths = r.error.issues.map((i) => i.path.join("."));
      expect(paths).toContain("componentes.0.ligante_id");
    }
  });

  it("aceita mistura_tipo válido do enum DB", () => {
    const r = DOSAGEM_FORM_SCHEMA.safeParse(formValido({ mistura_tipo: "cbuq_tradicional" }));
    expect(r.success).toBe(true);
  });

  it("rejeita mistura_tipo fora do enum", () => {
    const r = DOSAGEM_FORM_SCHEMA.safeParse(formValido({ mistura_tipo: "asfalto_quente" }));
    expect(r.success).toBe(false);
  });

  it("mistura_tipo vazio normaliza para undefined (opcional)", () => {
    const r = DOSAGEM_FORM_SCHEMA.safeParse(formValido({ mistura_tipo: "" }));
    expect(r.success).toBe(true);
  });

  it("temperatura_alvo vazia normaliza para undefined", () => {
    const r = DOSAGEM_FORM_SCHEMA.safeParse(formValido({ temperatura_alvo: "" }));
    expect(r.success).toBe(true);
    if (r.success) {
      expect(r.data.temperatura_alvo).toBeUndefined();
    }
  });

  it("faixa vazia normaliza para undefined", () => {
    const r = DOSAGEM_FORM_SCHEMA.safeParse(formValido({ faixa: "" }));
    expect(r.success).toBe(true);
    if (r.success) {
      expect(r.data.faixa).toBeUndefined();
    }
  });

  it("ativo false permanece false (parse já entrega boolean)", () => {
    const r = DOSAGEM_FORM_SCHEMA.safeParse(formValido({ ativo: false }));
    expect(r.success).toBe(true);
    if (r.success) {
      expect(r.data.ativo).toBe(false);
    }
  });
});

// --- Constantes ------------------------------------------------------------

describe("constantes", () => {
  it("COMPONENTE_CLASSES espelha o CHECK do mig 0058", () => {
    expect(COMPONENTE_CLASSES).toEqual(["AGREGADO", "CAP", "EMULSAO", "RAP", "OUTRO"]);
  });

  it("CLASSES_LIGANTE = CAP + EMULSAO (mesma regra do trigger)", () => {
    expect(CLASSES_LIGANTE).toEqual(["CAP", "EMULSAO"]);
  });

  it("MISTURA_TIPO_OPTIONS cobre os 7 valores do CHECK mistura_tipo", () => {
    expect(MISTURA_TIPO_OPTIONS.map((o) => o.value)).toEqual([
      "cbuq_tradicional",
      "cbuq_cap_pol",
      "cbuq_borracha",
      "wma",
      "microrevestimento",
      "tratamento_superficial",
      "pmq",
    ]);
  });
});

// --- Helpers ----------------------------------------------------------------

describe("somaPercentuais", () => {
  it("soma todos os percentuais", () => {
    expect(somaPercentuais([compCap({ percentual: 5.5 }), compAgregado({ percentual: 60 })])).toBe(65.5);
  });

  it("0 para array vazio", () => {
    expect(somaPercentuais([])).toBe(0);
  });
});

describe("teoresCalculados — espelha fn_dosagem_recalc_teores", () => {
  it("CAP + EMULSAO somam no teor ligante; RAP no teor RAP; AGREGADO ignorado", () => {
    const comps = [
      compCap({ percentual: 5 }),
      { classe: "EMULSAO", ligante_id: LIGANTE_ID, percentual: 3 },
      { classe: "RAP", material_petreo_id: MATERIAL_ID, percentual: 25 },
      compAgregado({ percentual: 67 }),
    ];
    const t = teoresCalculados(comps);
    expect(t.teorLigante).toBe(8);
    expect(t.teorRap).toBe(25);
  });

  it("sem ligantes → teores 0", () => {
    const t = teoresCalculados([compAgregado({ percentual: 100 })]);
    expect(t.teorLigante).toBe(0);
    expect(t.teorRap).toBe(0);
  });
});

describe("buildComponentesInsert", () => {
  it("atribui ordem 1..n, aplica XOR de nulls e mantém origem", () => {
    const values = DOSAGEM_FORM_SCHEMA.parse(
      formValido({
        componentes: [
          compCap({ origem_id: ORIGEM_ID }),
          compAgregado({ origem_id: ORIGEM_ID }),
        ],
      })
    );
    const rows = buildComponentesInsert(values, DOSAGEM_ID, TENANT_ID);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toEqual({
      tenant_id: TENANT_ID,
      dosagem_id: DOSAGEM_ID,
      classe: "CAP",
      ligante_id: LIGANTE_ID,
      material_petreo_id: null,
      percentual: 5.5,
      origem_id: ORIGEM_ID,
      ordem: 1,
    });
    expect(rows[1]).toEqual({
      tenant_id: TENANT_ID,
      dosagem_id: DOSAGEM_ID,
      classe: "AGREGADO",
      ligante_id: null,
      material_petreo_id: MATERIAL_ID,
      percentual: 60,
      origem_id: ORIGEM_ID,
      ordem: 2,
    });
  });

  it("origem ausente vira null", () => {
    const values = DOSAGEM_FORM_SCHEMA.parse(formValido());
    const rows = buildComponentesInsert(values, DOSAGEM_ID, TENANT_ID);
    expect(rows[0].origem_id).toBeNull();
  });
});
