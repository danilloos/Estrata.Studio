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
  id: GUID(1),
  sondagemId: GUID(3),
  clientUpdatedAt: "2026-12-25T10:00:00.000Z",
  ...local,
  comprimentoCm: 40,
  larguraCm: 40,
  defeitos: ["sem_defeito"],
  camadas: [camada],
};

describe("protocolo do aplicativo de campo", () => {
  it("lista os quatro tipos de operação", () => {
    expect([...CAMPO_OP_KINDS]).toEqual(["janela_dados", "janela_concluir", "testemunho_dados", "testemunho_concluir"]);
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
      id: GUID(4),
      sondagemId: GUID(5),
      clientUpdatedAt: "2026-12-25T10:00:00.000Z",
      ...local,
      camadas: [camada],
    };
    expect(CAMPO_OP_SCHEMA.safeParse(t).success).toBe(true);
    const muitas = Array.from({ length: 27 }, (_, i) => ({ ...camada, id: GUID(100 + i), ordem: i + 1 }));
    expect(CAMPO_OP_SCHEMA.safeParse({ ...t, camadas: muitas }).success).toBe(false);
  });

  it("concluir: janela só leva o id; testemunho exige data de extração e tapamento completo", () => {
    expect(
      CAMPO_OP_SCHEMA.safeParse({ kind: "janela_concluir", id: GUID(6), sondagemId: GUID(3), clientUpdatedAt: "2026-12-25T11:00:00.000Z" })
        .success
    ).toBe(true);
    const base = { kind: "testemunho_concluir", id: GUID(7), sondagemId: GUID(5), clientUpdatedAt: "2026-12-25T11:00:00.000Z" };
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
