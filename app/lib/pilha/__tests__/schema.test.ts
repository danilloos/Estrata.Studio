import { describe, it, expect } from "vitest";
import {
  PILHA_FORM_SCHEMA,
  PILHA_STATUS_TO_BADGE,
  PILHA_STATUS_LABEL,
  PILHA_CONTAMINACAO_OPTIONS,
  calcularTaxaContaminacao,
  isPilhaContaminada,
  type PilhaStatus,
} from "../schema";

/** Factory de input mínimo válido — testes sobrescrevem campos pontuais. */
function baseInput() {
  return {
    nome: "Pilha Teste",
  };
}

describe("PILHA_FORM_SCHEMA — campos obrigatórios", () => {
  it("aceita input mínimo (nome apenas)", () => {
    const r = PILHA_FORM_SCHEMA.safeParse(baseInput());
    expect(r.success).toBe(true);
  });

  it("rejeita nome vazio", () => {
    const r = PILHA_FORM_SCHEMA.safeParse({ ...baseInput(), nome: "" });
    expect(r.success).toBe(false);
    if (!r.success) {
      expect(r.error.issues[0].message).toMatch(/Informe o nome/);
    }
  });

  it("rejeita nome com mais de 140 caracteres", () => {
    const r = PILHA_FORM_SCHEMA.safeParse({
      ...baseInput(),
      nome: "P".repeat(141),
    });
    expect(r.success).toBe(false);
    if (!r.success) {
      expect(r.error.issues[0].message).toMatch(/Máximo 140/);
    }
  });
});

describe("PILHA_FORM_SCHEMA — opcionais de texto livre", () => {
  it("aceita rodovia, km, municipio opcionais", () => {
    const r = PILHA_FORM_SCHEMA.safeParse({
      ...baseInput(),
      rodovia: "SP-150",
      km: "KM 100+200",
      municipio: "São José dos Campos",
    });
    expect(r.success).toBe(true);
  });

  it("normaliza string vazia para undefined (permite select vazio)", () => {
    const r = PILHA_FORM_SCHEMA.safeParse({
      ...baseInput(),
      rodovia: "",
      municipio: "",
    });
    expect(r.success).toBe(true);
    if (r.success) {
      expect(r.data.rodovia).toBeUndefined();
      expect(r.data.municipio).toBeUndefined();
    }
  });

  it("rejeita observacao > 2000 chars", () => {
    const r = PILHA_FORM_SCHEMA.safeParse({
      ...baseInput(),
      observacao: "x".repeat(2001),
    });
    expect(r.success).toBe(false);
    if (!r.success) {
      expect(r.error.issues[0].message).toMatch(/Máximo 2000/);
    }
  });
});

describe("PILHA_FORM_SCHEMA — refine lat/lng (ambos ou nenhum)", () => {
  it("aceita ambos lat/lng dentro das faixas", () => {
    const r = PILHA_FORM_SCHEMA.safeParse({
      ...baseInput(),
      latitude: -23.5,
      longitude: -46.6,
    });
    expect(r.success).toBe(true);
  });

  it("aceita nenhum lat/lng", () => {
    const r = PILHA_FORM_SCHEMA.safeParse(baseInput());
    expect(r.success).toBe(true);
    if (r.success) {
      expect(r.data.latitude).toBeUndefined();
      expect(r.data.longitude).toBeUndefined();
    }
  });

  it("rejeita latitude sem longitude", () => {
    const r = PILHA_FORM_SCHEMA.safeParse({
      ...baseInput(),
      latitude: -23.5,
    });
    expect(r.success).toBe(false);
    if (!r.success) {
      // path aponta para o campo `latitude` (declarado no refine)
      expect(r.error.issues[0].path).toContain("latitude");
      expect(r.error.issues[0].message).toMatch(/juntos/);
    }
  });

  it("rejeita longitude sem latitude", () => {
    const r = PILHA_FORM_SCHEMA.safeParse({
      ...baseInput(),
      longitude: -46.6,
    });
    expect(r.success).toBe(false);
    if (!r.success) {
      expect(r.error.issues[0].message).toMatch(/juntos/);
    }
  });

  it("rejeita latitude fora da faixa [-90, 90]", () => {
    const r = PILHA_FORM_SCHEMA.safeParse({
      ...baseInput(),
      latitude: -91,
      longitude: -46.6,
    });
    expect(r.success).toBe(false);
    if (!r.success) {
      expect(r.error.issues[0].message).toMatch(/Latitude mínima/);
    }
  });

  it("rejeita longitude fora da faixa [-180, 180]", () => {
    const r = PILHA_FORM_SCHEMA.safeParse({
      ...baseInput(),
      latitude: -23.5,
      longitude: 200,
    });
    expect(r.success).toBe(false);
    if (!r.success) {
      expect(r.error.issues[0].message).toMatch(/Longitude máxima/);
    }
  });

  it("aceita lat/lng nos extremos exatos (-90/90, -180/180)", () => {
    const r = PILHA_FORM_SCHEMA.safeParse({
      ...baseInput(),
      latitude: -90,
      longitude: -180,
    });
    expect(r.success).toBe(true);
  });
});

describe("PILHA_FORM_SCHEMA — enums opcionais", () => {
  it("rejeita sentido inválido", () => {
    const r = PILHA_FORM_SCHEMA.safeParse({
      ...baseInput(),
      sentido: "norte",
    });
    expect(r.success).toBe(false);
  });

  it("aceita todos os valores canônicos de sentido", () => {
    for (const s of ["crescente", "decrescente", "ambos"]) {
      const r = PILHA_FORM_SCHEMA.safeParse({ ...baseInput(), sentido: s });
      expect(r.success).toBe(true);
    }
  });

  it("aceita todos os valores canônicos de cerca_tela", () => {
    for (const s of ["sem_protecao", "telada", "cercada"]) {
      const r = PILHA_FORM_SCHEMA.safeParse({ ...baseInput(), cerca_tela: s });
      expect(r.success).toBe(true);
    }
  });

  it("aceita todos os valores canônicos de tipo_estoque", () => {
    for (const s of ["definitivo", "temporario"]) {
      const r = PILHA_FORM_SCHEMA.safeParse({ ...baseInput(), tipo_estoque: s });
      expect(r.success).toBe(true);
    }
  });
});

describe("PILHA_FORM_SCHEMA — usina_id (T-97)", () => {
  it("aceita usina_id ausente (pilha avulsa)", () => {
    const r = PILHA_FORM_SCHEMA.safeParse(baseInput());
    expect(r.success).toBe(true);
    if (r.success) expect(r.data.usina_id).toBeUndefined();
  });

  it("normaliza usina_id vazio para undefined", () => {
    const r = PILHA_FORM_SCHEMA.safeParse({ ...baseInput(), usina_id: "" });
    expect(r.success).toBe(true);
    if (r.success) expect(r.data.usina_id).toBeUndefined();
  });

  it("aceita usina_id UUID válido", () => {
    const r = PILHA_FORM_SCHEMA.safeParse({
      ...baseInput(),
      usina_id: "11111111-1111-1111-1111-111111111111",
    });
    expect(r.success).toBe(true);
  });

  it("rejeita usina_id fora do formato UUID", () => {
    const r = PILHA_FORM_SCHEMA.safeParse({ ...baseInput(), usina_id: "nao-uuid" });
    expect(r.success).toBe(false);
  });
});

describe("PILHA_STATUS_TO_BADGE / PILHA_STATUS_LABEL", () => {
  it("cada PilhaStatus tem entrada no mapa de badge", () => {
    const statuses: PilhaStatus[] = ["disponivel", "atencao"];
    for (const s of statuses) {
      expect(PILHA_STATUS_TO_BADGE[s]).toBeDefined();
      expect(PILHA_STATUS_LABEL[s]).toBeDefined();
    }
  });

  it("disponivel mapeia para badge valido (success tone)", () => {
    expect(PILHA_STATUS_TO_BADGE.disponivel).toBe("valido");
  });

  it("atencao mapeia para badge atencao (attention tone)", () => {
    expect(PILHA_STATUS_TO_BADGE.atencao).toBe("atencao");
  });
});

// ---------------------------------------------------------------------------
// T-106 — qualidade do RAP no cadastro da pilha
// ---------------------------------------------------------------------------

describe("T-106 — campos de qualidade no PILHA_FORM_SCHEMA", () => {
  it("aceita cadastro sem nenhum campo de qualidade (todos opcionais)", () => {
    const r = PILHA_FORM_SCHEMA.safeParse(baseInput());
    expect(r.success).toBe(true);
    if (r.success) {
      expect(r.data.teor_cap_residual_percent).toBeUndefined();
      expect(r.data.contaminacao).toBeUndefined();
    }
  });

  it("aceita percentuais dentro de 0-100", () => {
    const r = PILHA_FORM_SCHEMA.safeParse({
      ...baseInput(),
      teor_cap_residual_percent: 4.5,
      umidade_percent: 0,
      finos_percent: 100,
    });
    expect(r.success).toBe(true);
  });

  it("rejeita percentual acima de 100 (espelha o CHECK da 0069)", () => {
    const r = PILHA_FORM_SCHEMA.safeParse({
      ...baseInput(),
      umidade_percent: 100.1,
    });
    expect(r.success).toBe(false);
  });

  it("rejeita percentual negativo", () => {
    const r = PILHA_FORM_SCHEMA.safeParse({
      ...baseInput(),
      finos_percent: -0.5,
    });
    expect(r.success).toBe(false);
  });

  it("aceita os 3 valores do domínio de contaminação", () => {
    for (const v of ["limpo", "organica", "inorganica"]) {
      const r = PILHA_FORM_SCHEMA.safeParse({ ...baseInput(), contaminacao: v });
      expect(r.success).toBe(true);
    }
  });

  it("rejeita contaminação fora do domínio (não é mais rótulo livre)", () => {
    const r = PILHA_FORM_SCHEMA.safeParse({
      ...baseInput(),
      contaminacao: "meio suja",
    });
    expect(r.success).toBe(false);
  });

  it("normaliza contaminação vazia (select em branco) para undefined", () => {
    const r = PILHA_FORM_SCHEMA.safeParse({ ...baseInput(), contaminacao: "" });
    expect(r.success).toBe(true);
    if (r.success) expect(r.data.contaminacao).toBeUndefined();
  });

  it("options do select cobrem o domínio inteiro, com rótulo pt-BR", () => {
    expect(PILHA_CONTAMINACAO_OPTIONS.map((o) => o.value)).toEqual([
      "limpo",
      "organica",
      "inorganica",
    ]);
    for (const o of PILHA_CONTAMINACAO_OPTIONS) expect(o.label).toBeTruthy();
  });
});

describe("T-106 — taxa de contaminação (KPI da /rap)", () => {
  it("limpo não conta como contaminada; orgânica e inorgânica contam", () => {
    expect(isPilhaContaminada("limpo")).toBe(false);
    expect(isPilhaContaminada("organica")).toBe(true);
    expect(isPilhaContaminada("inorganica")).toBe(true);
  });

  it("pilha sem medição não conta como contaminada nem entra no denominador", () => {
    expect(isPilhaContaminada(null)).toBe(false);
    const taxa = calcularTaxaContaminacao([
      { contaminacao: null },
      { contaminacao: null },
      { contaminacao: "organica" },
      { contaminacao: "limpo" },
    ]);
    expect(taxa.medidas).toBe(2);
    expect(taxa.contaminadas).toBe(1);
    expect(taxa.percentual).toBe(50);
  });

  it("percentual é null quando nenhuma pilha foi medida (não 0%)", () => {
    const taxa = calcularTaxaContaminacao([
      { contaminacao: null },
      { contaminacao: null },
    ]);
    expect(taxa.medidas).toBe(0);
    expect(taxa.percentual).toBeNull();
  });

  it("lista vazia não divide por zero", () => {
    expect(calcularTaxaContaminacao([])).toEqual({
      medidas: 0,
      contaminadas: 0,
      percentual: null,
    });
  });

  it("arredonda para 1 casa (1 de 3 = 33,3%)", () => {
    const taxa = calcularTaxaContaminacao([
      { contaminacao: "organica" },
      { contaminacao: "limpo" },
      { contaminacao: "limpo" },
    ]);
    expect(taxa.percentual).toBe(33.3);
  });
});
