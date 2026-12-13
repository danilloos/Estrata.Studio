/**
 * Testes do schema Zod do Ficha (T-40.0).
 *
 * Cobre:
 *   - FICHA_INSERT_SCHEMA parse válido/inválido (4 casos)
 *   - FICHA_STATUS_UPDATE_SCHEMA parse válido/inválido
 *   - buildFichaInsert monta payload correto
 *   - parseFicha_filters rejeita valores inválidos
 */
import { describe, it, expect } from "vitest";
import {
  FICHA_INSERT_SCHEMA,
  FICHA_STATUS_UPDATE_SCHEMA,
  FICHA_FAMILIAS,
  FICHA_FAMILIA_LABEL,
  FE_CODE_REGEX,
  buildFichaInsert,
  parseFichaFilters,
  FICHA_FILTERS_DEFAULT,
  isFichaFamilia,
  isFichaStatusFilterValue,
  type FichaInsertFormValues,
} from "../schema";

// ----------------------------------------------------------------------------
// Fixtures
// ----------------------------------------------------------------------------

const baseValid: FichaInsertFormValues = {
  fe_code: "FE17",
  familia: "ligantes",
  unidade: "Lab Central",
  obra: "Obra Teste",
  estaca_km: "423+500",
  contrato: "Contrato 001/2026",
  data_coleta: "2026-08-01",
  data_ensaio: "2026-08-02",
  atributos: { fornecedor: "XYZ" },
  resultado_bruto: { penetracao_r1: 65 },
};

// ----------------------------------------------------------------------------
// FICHA_INSERT_SCHEMA
// ----------------------------------------------------------------------------

describe("FICHA_INSERT_SCHEMA — parse válido", () => {
  it("parse mínimo válido (campos obrigatórios)", () => {
    const r = FICHA_INSERT_SCHEMA.safeParse(baseValid);
    expect(r.success).toBe(true);
    if (r.success) {
      expect(r.data.fe_code).toBe("FE17");
      expect(r.data.familia).toBe("ligantes");
      expect(r.data.atributos).toEqual({ fornecedor: "XYZ" });
    }
  });

  it("normaliza fe_code para UPPER caso ('fe17' → 'FE17')", () => {
    const r = FICHA_INSERT_SCHEMA.safeParse({ ...baseValid, fe_code: "fe17" });
    expect(r.success).toBe(true);
    if (r.success) {
      expect(r.data.fe_code).toBe("FE17");
    }
  });

  it("campos opcionais vazios viram undefined via transform", () => {
    const r = FICHA_INSERT_SCHEMA.safeParse({
      ...baseValid,
      rodovia: "",
      variante: "",
      pista: "",
    });
    expect(r.success).toBe(true);
    if (r.success) {
      expect(r.data.rodovia).toBeUndefined();
      expect(r.data.variante).toBeUndefined();
      expect(r.data.pista).toBeUndefined();
    }
  });

  it("atributos/resultado_bruto default para {} quando omitidos", () => {
    const { atributos: _a, resultado_bruto: _r, ...semJsonb } = baseValid;
    void _a;
    void _r;
    const r = FICHA_INSERT_SCHEMA.safeParse(semJsonb);
    expect(r.success).toBe(true);
    if (r.success) {
      expect(r.data.atributos).toEqual({});
      expect(r.data.resultado_bruto).toEqual({});
    }
  });
});

describe("FICHA_INSERT_SCHEMA — parse inválido", () => {
  it("rejeita fe_code fora do padrão FE##", () => {
    const r = FICHA_INSERT_SCHEMA.safeParse({ ...baseValid, fe_code: "FE170" });
    expect(r.success).toBe(false);
  });

  it("rejeita familia fora do enum", () => {
    const r = FICHA_INSERT_SCHEMA.safeParse({
      ...baseValid,
      familia: "inexistente",
    });
    expect(r.success).toBe(false);
  });

  it("rejeita data_coleta fora do formato ISO", () => {
    const r = FICHA_INSERT_SCHEMA.safeParse({
      ...baseValid,
      data_coleta: "01/08/2026",
    });
    expect(r.success).toBe(false);
  });

  it("rejeita hora_ensaio fora do padrão HH:MM", () => {
    const r = FICHA_INSERT_SCHEMA.safeParse({
      ...baseValid,
      hora_ensaio: "14h30",
    });
    expect(r.success).toBe(false);
  });

  it("rejeita obra_id vazio (obra obrigatório)", () => {
    const r = FICHA_INSERT_SCHEMA.safeParse({ ...baseValid, obra: "" });
    expect(r.success).toBe(false);
  });
});

// ----------------------------------------------------------------------------
// buildFichaInsert
// ----------------------------------------------------------------------------

describe("buildFichaInsert — monta payload", () => {
  it("transfere valores validados + ctx para payload", () => {
    const parsed = FICHA_INSERT_SCHEMA.safeParse(baseValid);
    if (!parsed.success) throw new Error("fixture deveria passar");
    const payload = buildFichaInsert(parsed.data, {
      tenantId: "tenant-123",
      obraId: "obra-456",
      userId: "user-789",
    });
    expect(payload.tenant_id).toBe("tenant-123");
    expect(payload.obra_id).toBe("obra-456");
    expect(payload.fe_code).toBe("FE17");
    expect(payload.familia).toBe("ligantes");
    expect(payload.criado_por).toBe("user-789");
    expect(payload.atributos).toEqual({ fornecedor: "XYZ" });
  });

  it("campos opcionais ausentes viram null no payload", () => {
    const parsed = FICHA_INSERT_SCHEMA.safeParse(baseValid);
    if (!parsed.success) throw new Error("fixture deveria passar");
    const payload = buildFichaInsert(parsed.data, {
      tenantId: "t",
      obraId: "o",
      userId: null,
    });
    expect(payload.variante).toBeNull();
    expect(payload.rodovia).toBeNull();
    expect(payload.pista).toBeNull();
    expect(payload.ensaio_id).toBeNull();
    expect(payload.criado_por).toBeNull();
  });
});

// ----------------------------------------------------------------------------
// FICHA_STATUS_UPDATE_SCHEMA
// ----------------------------------------------------------------------------

describe("FICHA_STATUS_UPDATE_SCHEMA — state machine", () => {
  it("parse válido: fichaId UUID + novoStatus canônico", () => {
    const r = FICHA_STATUS_UPDATE_SCHEMA.safeParse({
      fichaId: "550e8400-e29b-41d4-a716-446655440000",
      novoStatus: "validado",
    });
    expect(r.success).toBe(true);
    if (r.success) {
      expect(r.data.novoStatus).toBe("validado");
    }
  });

  it("aceita justificativa opcional", () => {
    const r = FICHA_STATUS_UPDATE_SCHEMA.safeParse({
      fichaId: "550e8400-e29b-41d4-a716-446655440000",
      novoStatus: "reprovado",
      justificativa: "Resultado fora da faixa de aceitação",
    });
    expect(r.success).toBe(true);
  });

  it("rejeita fichaId não-UUID", () => {
    const r = FICHA_STATUS_UPDATE_SCHEMA.safeParse({
      fichaId: "not-a-uuid",
      novoStatus: "validado",
    });
    expect(r.success).toBe(false);
  });

  it("rejeita novoStatus fora do enum", () => {
    const r = FICHA_STATUS_UPDATE_SCHEMA.safeParse({
      fichaId: "550e8400-e29b-41d4-a716-446655440000",
      novoStatus: "VALIDADO", // case-sensitive
    });
    expect(r.success).toBe(false);
  });

  it("parecer vazio vira undefined", () => {
    const r = FICHA_STATUS_UPDATE_SCHEMA.safeParse({
      fichaId: "550e8400-e29b-41d4-a716-446655440000",
      novoStatus: "validado",
      parecer: "",
    });
    expect(r.success).toBe(true);
    if (r.success) {
      expect(r.data.parecer).toBeUndefined();
    }
  });
});

// ----------------------------------------------------------------------------
// parseFichaFilters
// ----------------------------------------------------------------------------

describe("parseFichaFilters — URL searchParams", () => {
  it("default sem filtros", () => {
    expect(parseFichaFilters({})).toEqual(FICHA_FILTERS_DEFAULT);
  });

  it("familia válida é aceita, invalida rejeitada", () => {
    const r = parseFichaFilters({ familia: "ligantes" });
    expect(r.familia).toBe("ligantes");

    const r2 = parseFichaFilters({ familia: "foo" });
    expect(r2.familia).toBeNull();
  });

  it("status canônico é aceito", () => {
    expect(parseFichaFilters({ status: "em_ensaio" }).status).toBe("em_ensaio");
    expect(parseFichaFilters({ status: "Em_Ensaio" }).status).toBeNull();
  });

  it("feCode no padrão FE## é aceito e normalizado UPPER", () => {
    expect(parseFichaFilters({ feCode: "fe17" }).feCode).toBe("FE17");
    expect(parseFichaFilters({ feCode: "FE999" }).feCode).toBeNull();
  });

  it("datas ISO válidas são aceitas, inválidas rejeitadas", () => {
    expect(parseFichaFilters({ dataInicio: "2026-08-01" }).dataInicio).toBe(
      "2026-08-01"
    );
    expect(parseFichaFilters({ dataInicio: "01/08/2026" }).dataInicio).toBeNull();
  });
});

describe("parseFichaFilters — T-234 rodovia e conformidade", () => {
  it("rodovia livre (texto curto) é aceita e aparada; vazia vira null", () => {
    expect(parseFichaFilters({ rodovia: " BR-116 " }).rodovia).toBe("BR-116");
    expect(parseFichaFilters({ rodovia: "   " }).rodovia).toBeNull();
    expect(parseFichaFilters({ rodovia: "x".repeat(200) }).rodovia).toBeNull();
  });

  it("conformidade: só os três valores canônicos", () => {
    expect(parseFichaFilters({ conformidade: "nao_conforme" }).conformidade).toBe("nao_conforme");
    expect(parseFichaFilters({ conformidade: "conforme" }).conformidade).toBe("conforme");
    expect(parseFichaFilters({ conformidade: "sem_status" }).conformidade).toBe("sem_status");
    expect(parseFichaFilters({ conformidade: "talvez" }).conformidade).toBeNull();
  });
});

// ----------------------------------------------------------------------------
// Helpers auxiliares
// ----------------------------------------------------------------------------

describe("helpers auxiliares", () => {
  it("FICHA_FAMILIAS tem 4 valores canônicos", () => {
    expect(FICHA_FAMILIAS.length).toBe(4);
    expect(FICHA_FAMILIAS).toContain("ligantes");
    expect(FICHA_FAMILIAS).toContain("solos_agregados");
  });

  it("FICHA_FAMILIA_LABEL cobre todas as familias", () => {
    for (const f of FICHA_FAMILIAS) {
      expect(FICHA_FAMILIA_LABEL[f].length).toBeGreaterThan(0);
    }
  });

  it("isFichaFamilia true para canônicos, false caso contrário", () => {
    expect(isFichaFamilia("ligantes")).toBe(true);
    expect(isFichaFamilia("foo")).toBe(false);
  });

  it("FE_CODE_REGEX valida FE17, rejeita FE999/fe17 vazio", () => {
    expect(FE_CODE_REGEX.test("FE17")).toBe(true);
    expect(FE_CODE_REGEX.test("FE00")).toBe(true);
    expect(FE_CODE_REGEX.test("FE999")).toBe(false);
    expect(FE_CODE_REGEX.test("fe17")).toBe(false);
    expect(FE_CODE_REGEX.test("")).toBe(false);
  });

  it("isFichaStatusFilterValue aceita 'todos' + status canônicos", () => {
    expect(isFichaStatusFilterValue("todos")).toBe(true);
    expect(isFichaStatusFilterValue("rascunho")).toBe(true);
    expect(isFichaStatusFilterValue("qualquer")).toBe(false);
  });
});
