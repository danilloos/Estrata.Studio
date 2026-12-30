import { describe, it, expect } from "vitest";
import {
  PAVIMENTO_CAMADA_TIPO_FORM_SCHEMA,
  PAVIMENTO_DIMENSIONAMENTO_FORM_SCHEMA,
  buildCamadasInsert,
  isPavimentoCamadaGrupo,
  type PavimentoDimensionamentoFormValues,
} from "../schema";

const TIPO_ID_1 = "33333333-3333-3333-3333-333333333333";
const TIPO_ID_2 = "44444444-4444-4444-4444-444444444444";

function baseValues(): PavimentoDimensionamentoFormValues {
  return {
    rodovia: "BR-116",
    km_inicial: 100,
    km_final: 100.5,
    sentido: "crescente",
    pista: "principal",
    faixa: "faixa_1",
    latitude: -23.5,
    longitude: -46.6,
    numero_n: 1_500_000,
    numero_referencia: "Prancha 42/A",
    projetista_nome: "Eng. Fulana de Tal",
    observacao: undefined,
    ativo: true,
    camadas: [
      { tipo_id: TIPO_ID_1, espessura_cm: 20 },
      { tipo_id: TIPO_ID_2, espessura_cm: 5 },
    ],
  };
}

describe("isPavimentoCamadaGrupo", () => {
  it("aceita os 2 grupos válidos", () => {
    expect(isPavimentoCamadaGrupo("estrutura_pavimento")).toBe(true);
    expect(isPavimentoCamadaGrupo("revestimento")).toBe(true);
  });

  it("rejeita grupo desconhecido", () => {
    expect(isPavimentoCamadaGrupo("sub_base")).toBe(false);
  });
});

describe("PAVIMENTO_CAMADA_TIPO_FORM_SCHEMA", () => {
  it("aceita payload válido", () => {
    const parsed = PAVIMENTO_CAMADA_TIPO_FORM_SCHEMA.safeParse({
      grupo: "estrutura_pavimento",
      nome: "Sub-Base",
      ordem: 1,
      ativo: true,
    });
    expect(parsed.success).toBe(true);
  });

  it("rejeita grupo fora do catálogo fechado", () => {
    const parsed = PAVIMENTO_CAMADA_TIPO_FORM_SCHEMA.safeParse({
      grupo: "drenagem",
      nome: "Dreno",
      ordem: 0,
      ativo: true,
    });
    expect(parsed.success).toBe(false);
  });

  it("rejeita nome vazio", () => {
    const parsed = PAVIMENTO_CAMADA_TIPO_FORM_SCHEMA.safeParse({
      grupo: "revestimento",
      nome: "",
      ordem: 0,
      ativo: true,
    });
    expect(parsed.success).toBe(false);
  });
});

describe("PAVIMENTO_DIMENSIONAMENTO_FORM_SCHEMA", () => {
  it("aceita payload válido completo", () => {
    const parsed = PAVIMENTO_DIMENSIONAMENTO_FORM_SCHEMA.safeParse(baseValues());
    expect(parsed.success).toBe(true);
  });

  it("rejeita numero_n <= 0", () => {
    const parsed = PAVIMENTO_DIMENSIONAMENTO_FORM_SCHEMA.safeParse({
      ...baseValues(),
      numero_n: 0,
    });
    expect(parsed.success).toBe(false);
  });

  it("rejeita camadas vazio (mínimo 1)", () => {
    const parsed = PAVIMENTO_DIMENSIONAMENTO_FORM_SCHEMA.safeParse({
      ...baseValues(),
      camadas: [],
    });
    expect(parsed.success).toBe(false);
  });

  it("rejeita camada com espessura <= 0", () => {
    const parsed = PAVIMENTO_DIMENSIONAMENTO_FORM_SCHEMA.safeParse({
      ...baseValues(),
      camadas: [{ tipo_id: TIPO_ID_1, espessura_cm: 0 }],
    });
    expect(parsed.success).toBe(false);
  });

  it("rejeita camada com tipo_id fora do formato UUID", () => {
    const parsed = PAVIMENTO_DIMENSIONAMENTO_FORM_SCHEMA.safeParse({
      ...baseValues(),
      camadas: [{ tipo_id: "nao-uuid", espessura_cm: 10 }],
    });
    expect(parsed.success).toBe(false);
  });

  it("rejeita km_final menor que km_inicial", () => {
    const parsed = PAVIMENTO_DIMENSIONAMENTO_FORM_SCHEMA.safeParse({
      ...baseValues(),
      km_inicial: 100,
      km_final: 50,
    });
    expect(parsed.success).toBe(false);
  });

  it("rejeita numero_referencia vazio", () => {
    const parsed = PAVIMENTO_DIMENSIONAMENTO_FORM_SCHEMA.safeParse({
      ...baseValues(),
      numero_referencia: "",
    });
    expect(parsed.success).toBe(false);
  });

  it("rejeita projetista_nome vazio", () => {
    const parsed = PAVIMENTO_DIMENSIONAMENTO_FORM_SCHEMA.safeParse({
      ...baseValues(),
      projetista_nome: "",
    });
    expect(parsed.success).toBe(false);
  });
});

describe("buildCamadasInsert", () => {
  it("atribui ordem sequencial a partir de 0, preservando a ordem do array", () => {
    const camadas = buildCamadasInsert(baseValues());
    expect(camadas).toEqual([
      { tipo_id: TIPO_ID_1, espessura_cm: 20, ordem: 0 },
      { tipo_id: TIPO_ID_2, espessura_cm: 5, ordem: 1 },
    ]);
  });
});
