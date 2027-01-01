import { describe, it, expect } from "vitest";
import { FRESAGEM_FORM_SCHEMA, FRESAGEM_UPDATE_SCHEMA, buildFresagemInsert, type FresagemFormValues } from "../schema";

const OBRA_ID = "obra-1";
const TRECHO_ID = "trecho-1";
const EMPREITEIRA_ID = "11111111-1111-1111-1111-111111111111";
const EQUIPAMENTO_ID = "22222222-2222-2222-2222-222222222222";
const PATIO_ID = "33333333-3333-3333-3333-333333333333";
const USINA_ID = "44444444-4444-4444-4444-444444444444";

function baseValues(overrides: Partial<FresagemFormValues> = {}): FresagemFormValues {
  return {
    rodovia: "BR-116",
    km_inicial: 100,
    km_final: 105,
    sentido: "crescente",
    pista: "principal",
    faixa: "faixa_1",
    latitude: -23.5,
    longitude: -46.6,
    empreiteira_id: EMPREITEIRA_ID,
    equipamento_id: EQUIPAMENTO_ID,
    destino_tipo: "patio",
    patio_id: PATIO_ID,
    usina_id: "",
    data: "2026-08-21",
    hora: "14:30",
    medida: "volume_solto",
    quantidade: 50,
    largura_m: 3.5,
    placa_caminhao: "ABC1234",
    observacao: undefined,
    ...overrides,
  };
}

describe("FRESAGEM_FORM_SCHEMA", () => {
  it("aceita payload válido (placa formato antigo)", () => {
    expect(FRESAGEM_FORM_SCHEMA.safeParse(baseValues()).success).toBe(true);
  });

  it("aceita placa formato Mercosul", () => {
    expect(FRESAGEM_FORM_SCHEMA.safeParse(baseValues({ placa_caminhao: "ABC1D23" })).success).toBe(true);
  });

  it("rejeita placa em formato inválido", () => {
    expect(FRESAGEM_FORM_SCHEMA.safeParse(baseValues({ placa_caminhao: "12345" })).success).toBe(false);
  });

  it("aceita placa digitada com hífen ou espaço e grava normalizada (abc-1234)", () => {
    const parsed = FRESAGEM_FORM_SCHEMA.safeParse(baseValues({ placa_caminhao: "abc-1234" }));
    expect(parsed.success).toBe(true);
    if (parsed.success) expect(parsed.data.placa_caminhao).toBe("ABC1234");
    const upd = FRESAGEM_UPDATE_SCHEMA.safeParse({ medida: "peso", quantidade: 10, largura_m: 3, placa_caminhao: "abc 1d23" });
    expect(upd.success && upd.data.placa_caminhao).toBe("ABC1D23");
  });

  it("normaliza placa minúscula pra maiúscula", () => {
    const parsed = FRESAGEM_FORM_SCHEMA.safeParse(baseValues({ placa_caminhao: "abc1234" }));
    expect(parsed.success).toBe(true);
    if (parsed.success) expect(parsed.data.placa_caminhao).toBe("ABC1234");
  });

  it("rejeita quantidade <= 0", () => {
    expect(FRESAGEM_FORM_SCHEMA.safeParse(baseValues({ quantidade: 0 })).success).toBe(false);
  });

  it("rejeita largura_m <= 0", () => {
    expect(FRESAGEM_FORM_SCHEMA.safeParse(baseValues({ largura_m: 0 })).success).toBe(false);
  });

  it("rejeita empreiteira_id fora do formato UUID", () => {
    expect(FRESAGEM_FORM_SCHEMA.safeParse(baseValues({ empreiteira_id: "nao-uuid" })).success).toBe(false);
  });

  it("rejeita km_final < km_inicial (trechoKmRefine)", () => {
    const parsed = FRESAGEM_FORM_SCHEMA.safeParse(baseValues({ km_inicial: 105, km_final: 100 }));
    expect(parsed.success).toBe(false);
  });

  it("rejeita data fora do formato ISO", () => {
    expect(FRESAGEM_FORM_SCHEMA.safeParse(baseValues({ data: "21/08/2026" })).success).toBe(false);
  });

  it("rejeita hora fora do formato HH:MM", () => {
    expect(FRESAGEM_FORM_SCHEMA.safeParse(baseValues({ hora: "14h30" })).success).toBe(false);
  });

  it("aceita destino_tipo usina com usina_id preenchido", () => {
    const parsed = FRESAGEM_FORM_SCHEMA.safeParse(
      baseValues({ destino_tipo: "usina", patio_id: "", usina_id: USINA_ID })
    );
    expect(parsed.success).toBe(true);
  });

  it("rejeita destino_tipo patio sem patio_id", () => {
    expect(FRESAGEM_FORM_SCHEMA.safeParse(baseValues({ destino_tipo: "patio", patio_id: "" })).success).toBe(false);
  });

  it("rejeita destino_tipo usina sem usina_id", () => {
    expect(FRESAGEM_FORM_SCHEMA.safeParse(baseValues({ destino_tipo: "usina", usina_id: "" })).success).toBe(false);
  });
});

describe("FRESAGEM_UPDATE_SCHEMA", () => {
  it("aceita payload válido", () => {
    expect(
      FRESAGEM_UPDATE_SCHEMA.safeParse({ medida: "peso", quantidade: 10, largura_m: 3, placa_caminhao: "ABC1234" }).success
    ).toBe(true);
  });

  it("rejeita placa inválida", () => {
    expect(
      FRESAGEM_UPDATE_SCHEMA.safeParse({ medida: "peso", quantidade: 10, largura_m: 3, placa_caminhao: "xx" }).success
    ).toBe(false);
  });
});

describe("buildFresagemInsert", () => {
  it("monta payload com trecho_id/obra_id injetados", () => {
    const payload = buildFresagemInsert(baseValues(), TRECHO_ID, OBRA_ID);
    expect(payload).toEqual({
      trecho_id: TRECHO_ID,
      empreiteira_id: EMPREITEIRA_ID,
      equipamento_id: EQUIPAMENTO_ID,
      patio_id: PATIO_ID,
      usina_id: null,
      data: "2026-08-21",
      hora: "14:30",
      medida: "volume_solto",
      massa_t: null,
      volume_m3: 50,
      largura_m: 3.5,
      placa_caminhao: "ABC1234",
      observacao: null,
      obra_id: OBRA_ID,
    });
  });

  it("peso da balança grava só a massa; volume cortado grava só o volume", () => {
    expect(buildFresagemInsert(baseValues({ medida: "peso", quantidade: 18.4 }), TRECHO_ID, OBRA_ID)).toMatchObject({ medida: "peso", massa_t: 18.4, volume_m3: null });
    expect(buildFresagemInsert(baseValues({ medida: "volume_cortado", quantidade: 7 }), TRECHO_ID, OBRA_ID)).toMatchObject({ medida: "volume_cortado", massa_t: null, volume_m3: 7 });
  });

  it("propaga observacao quando presente", () => {
    const payload = buildFresagemInsert(baseValues({ observacao: "teste" }), TRECHO_ID, OBRA_ID);
    expect(payload.observacao).toBe("teste");
  });

  it("monta payload com usina_id quando destino_tipo é usina", () => {
    const payload = buildFresagemInsert(
      baseValues({ destino_tipo: "usina", patio_id: "", usina_id: USINA_ID }),
      TRECHO_ID,
      OBRA_ID
    );
    expect(payload.patio_id).toBeNull();
    expect(payload.usina_id).toBe(USINA_ID);
  });
});
