// @vitest-environment node
import { describe, expect, it } from "vitest";
import { CAMPO_OP_KINDS, CAMPO_OP_SCHEMA, type CampoOp } from "@/lib/campo/protocolo";

const GUID = (n: number) => `00000000-0000-0000-0000-${String(n).padStart(12, "0")}`;

const camada = {
  id: GUID(10),
  ordem: 1,
  funcao: "revestimento",
  materialCod: "concreto_asfaltico",
  espessuraCm: 5,
  descricao: "CBUQ envelhecido",
  estados: ["sem_alteracao_visivel"],
};

const local = {
  projetoId: GUID(2),
  rodovia: "BR-000/XX",
  km: 12.3,
  pavPista: "principal",
  pavTipoPista: "dupla",
  pavFaixa: "faixa_1",
  pavSentido: "crescente",
};

const janelaDados = {
  kind: "janela_dados",
  sondagemId: GUID(3),
  registradoEm: "2026-12-25T10:00:00.000Z",
  codigoProvisorio: "J-7K2M-01",
  ...local,
  comprimentoCm: 40,
  larguraCm: 40,
  defeitos: ["sem_defeito"],
  camadas: [camada],
};

describe("protocolo do aplicativo de campo", () => {
  it("lista os tipos de operação: a janela e a ficha não têm conclusão", () => {
    expect([...CAMPO_OP_KINDS]).toEqual(["janela_dados", "testemunho_dados", "testemunho_concluir", "ficha_dados"]);
  });

  it("ficha: aceita valores, linhas e leituras; barra ficha fora da lista e volume fora do teto", () => {
    const id = "00000000-0000-4000-8000-000000000001";
    const base = { kind: "ficha_dados", fichaId: id, registradoEm: "2026-12-26T12:00:00.000Z", codigoProvisorio: "F-ABCDEF", obraId: id, feCode: "FE21", atributos: { camada: "Capa" }, resultadoBruto: { registros: [{ caminhao_placa: "AAA0A00", temp_caminhao: 160 }] } };
    const passa = (extra: object) => CAMPO_OP_SCHEMA.safeParse({ ...base, ...extra }).success;
    expect(passa({})).toBe(true);
    expect(passa({ feCode: "FE33", resultadoBruto: { leituras_tabela: { values: { ponto: { l1: 2.3 } } } } })).toBe(true);
    expect(passa({ feCode: "FE02" })).toBe(false);
    expect(passa({ resultadoBruto: { registros: Array.from({ length: 61 }, () => ({})) } })).toBe(false);
    expect(passa({ atributos: Object.fromEntries(Array.from({ length: 41 }, (_, i) => [`c${i}`, 1])) })).toBe(false);
    expect(passa({ atributos: { camada: "x".repeat(201) } })).toBe(false);
  });

  it("exige o código do aparelho e a hora do registro; espessura em centímetro inteiro, a partir de 1", () => {
    const { codigoProvisorio: _c, ...semCodigo } = janelaDados;
    expect(CAMPO_OP_SCHEMA.safeParse(semCodigo).success).toBe(false);
    expect(CAMPO_OP_SCHEMA.safeParse({ ...janelaDados, registradoEm: "ontem" }).success).toBe(false);
    for (const espessuraCm of [0, 4.5]) {
      expect(CAMPO_OP_SCHEMA.safeParse({ ...janelaDados, camadas: [{ ...camada, espessuraCm }] }).success).toBe(false);
    }
  });

  it("recusa dia que não existe na data da camada", () => {
    const { comprimentoCm: _a, larguraCm: _b, defeitos: _d, ...resto } = janelaDados;
    const t = { ...resto, kind: "testemunho_dados" };
    expect(CAMPO_OP_SCHEMA.safeParse({ ...t, dataCamada: "2026-02-28" }).success).toBe(true);
    expect(CAMPO_OP_SCHEMA.safeParse({ ...t, dataCamada: "2026-02-31" }).success).toBe(false);
  });

  it("coordenada vem inteira ou não vem", () => {
    expect(CAMPO_OP_SCHEMA.safeParse({ ...janelaDados, latitude: -8.1 }).success).toBe(false);
    expect(CAMPO_OP_SCHEMA.safeParse({ ...janelaDados, latitude: -8.1, longitude: -39.1 }).success).toBe(true);
  });

  it("aceita janela_dados válida", () => {
    expect(CAMPO_OP_SCHEMA.safeParse(janelaDados).success).toBe(true);
  });

  it("recusa defeito fora da lista e 'sem_defeito' misturado", () => {
    expect(CAMPO_OP_SCHEMA.safeParse({ ...janelaDados, defeitos: ["XX"] }).success).toBe(false);
    expect(CAMPO_OP_SCHEMA.safeParse({ ...janelaDados, defeitos: ["sem_defeito", "FI"] }).success).toBe(false);
  });

  it("recusa faixa 'central' e sentido 'ambos'", () => {
    expect(CAMPO_OP_SCHEMA.safeParse({ ...janelaDados, pavFaixa: "central" }).success).toBe(false);
    expect(CAMPO_OP_SCHEMA.safeParse({ ...janelaDados, pavSentido: "ambos" }).success).toBe(false);
  });

  it("recusa acostamento sem lado", () => {
    expect(CAMPO_OP_SCHEMA.safeParse({ ...janelaDados, pavFaixa: "acostamento" }).success).toBe(false);
    expect(CAMPO_OP_SCHEMA.safeParse({ ...janelaDados, pavFaixa: "acostamento", lado: "LD" }).success).toBe(true);
  });

  it("recusa dimensão não positiva da janela", () => {
    expect(CAMPO_OP_SCHEMA.safeParse({ ...janelaDados, comprimentoCm: 0 }).success).toBe(false);
  });

  it("recusa estado que não vale para a camada e material 'outro' sem tipo", () => {
    expect(CAMPO_OP_SCHEMA.safeParse({ ...janelaDados, camadas: [{ ...camada, estados: ["expansiva"] }] }).success).toBe(false);
    expect(
      CAMPO_OP_SCHEMA.safeParse({ ...janelaDados, camadas: [{ ...camada, materialCod: "outro", materialTexto: "Fresado" }] }).success
    ).toBe(false);
  });

  it("aceita testemunho_dados e recusa mais de 26 camadas", () => {
    const t = {
      kind: "testemunho_dados",
      sondagemId: GUID(5),
      registradoEm: "2026-12-25T10:00:00.000Z",
      codigoProvisorio: "T-7K2M-01",
      codigoReservado: "CPA-0012",
      ...local,
      camadas: [camada],
    };
    expect(CAMPO_OP_SCHEMA.safeParse(t).success).toBe(true);
    const muitas = Array.from({ length: 27 }, (_, i) => ({ ...camada, id: GUID(100 + i), ordem: i + 1 }));
    expect(CAMPO_OP_SCHEMA.safeParse({ ...t, camadas: muitas }).success).toBe(false);
  });

  it("concluir o testemunho exige data de extração e tapamento completo", () => {
    const base = { kind: "testemunho_concluir", sondagemId: GUID(5) };
    expect(CAMPO_OP_SCHEMA.safeParse(base).success).toBe(false);
    expect(CAMPO_OP_SCHEMA.safeParse({ ...base, extraidoEm: "2026-12-25T10:30:00.000Z" }).success).toBe(true);
    expect(
      CAMPO_OP_SCHEMA.safeParse({ ...base, extraidoEm: "2026-12-25T10:30:00.000Z", tapadoEm: "2026-12-25T10:45:00.000Z" }).success
    ).toBe(false);
    expect(
      CAMPO_OP_SCHEMA.safeParse({
        ...base,
        extraidoEm: "2026-12-25T10:30:00.000Z",
        tapadoEm: "2026-12-25T10:45:00.000Z",
        tapamentoMaterial: "CBUQ a frio",
      }).success
    ).toBe(true);
  });

  it("recusa tipo desconhecido", () => {
    expect(CAMPO_OP_SCHEMA.safeParse({ ...janelaDados, kind: "saida_create" }).success).toBe(false);
  });

  it("o tipo CampoOp cobre a janela_dados do exemplo", () => {
    const r = CAMPO_OP_SCHEMA.parse(janelaDados);
    const op: CampoOp = r;
    expect(op.kind).toBe("janela_dados");
  });
});
