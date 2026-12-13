import { describe, it, expect } from "vitest";
import { PERFIL_FORM_SCHEMA } from "../schema";

describe("PERFIL_FORM_SCHEMA", () => {
  function base(overrides: Record<string, unknown> = {}) {
    return { nome: "Maria Silva", cargo: "", setor: "", ...overrides };
  }

  it("aceita payload mínimo (só nome)", () => {
    expect(PERFIL_FORM_SCHEMA.safeParse(base()).success).toBe(true);
  });

  it("rejeita nome curto", () => {
    expect(PERFIL_FORM_SCHEMA.safeParse(base({ nome: "A" })).success).toBe(false);
  });

  it("descarta telefone se vier no payload (minimização de dados)", () => {
    const parsed = PERFIL_FORM_SCHEMA.safeParse(base({ telefone: "(11) 91234-5678" }));
    expect(parsed.success).toBe(true);
    if (parsed.success) expect(parsed.data).not.toHaveProperty("telefone");
  });

  it("cargo/setor vazios viram null", () => {
    const parsed = PERFIL_FORM_SCHEMA.safeParse(base({ cargo: "", setor: "" }));
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.cargo).toBeNull();
      expect(parsed.data.setor).toBeNull();
    }
  });

  it("aceita cargo/setor preenchidos", () => {
    const parsed = PERFIL_FORM_SCHEMA.safeParse(base({ cargo: "Engenheiro", setor: "Qualidade" }));
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.cargo).toBe("Engenheiro");
      expect(parsed.data.setor).toBe("Qualidade");
    }
  });
});
