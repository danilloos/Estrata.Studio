import { describe, it, expect } from "vitest";
import { CANCELAMENTO_SCHEMA, CORRECAO_SCHEMA, LIGACAO_SCHEMA, MOLDAGEM_SCHEMA } from "../schema";

const ID = "00000000-0000-0000-0000-0000000000f1";
const base = { peca: "Laje do bloco 3", dataMoldagem: "2026-12-01", fckMpa: "30", idades: ["7", "28", "28"] };

describe("MOLDAGEM_SCHEMA", () => {
  it("aceita o mínimo e converte os números", () => {
    const r = MOLDAGEM_SCHEMA.parse(base);
    expect(r).toEqual({
      peca: "Laje do bloco 3",
      dataMoldagem: "2026-12-01",
      horaMoldagem: null,
      fckMpa: 30,
      notaFiscal: null,
      observacao: null,
      idades: [7, 28, 28],
    });
  });

  it("aceita vírgula no fck, hora, nota e observação; campo opcional vazio vira null", () => {
    const r = MOLDAGEM_SCHEMA.parse({ ...base, fckMpa: " 32,5 ", horaMoldagem: "08:30", notaFiscal: " NF 123 ", observacao: "" });
    expect(r.fckMpa).toBe(32.5);
    expect(r.horaMoldagem).toBe("08:30");
    expect(r.notaFiscal).toBe("NF 123");
    expect(r.observacao).toBeNull();
    expect(MOLDAGEM_SCHEMA.parse({ ...base, horaMoldagem: "" }).horaMoldagem).toBeNull();
  });

  it("peça concretada é obrigatória e tem teto", () => {
    expect(MOLDAGEM_SCHEMA.safeParse({ ...base, peca: "   " }).success).toBe(false);
    expect(MOLDAGEM_SCHEMA.safeParse({ ...base, peca: undefined }).success).toBe(false);
    expect(MOLDAGEM_SCHEMA.safeParse({ ...base, peca: "x".repeat(201) }).success).toBe(false);
    expect(MOLDAGEM_SCHEMA.safeParse({ ...base, peca: "x".repeat(200) }).success).toBe(true);
  });

  it("data inexistente ou fora do formato é recusada", () => {
    for (const d of ["", "01/12/2026", "2026-02-30", "2026-13-01", undefined]) {
      expect(MOLDAGEM_SCHEMA.safeParse({ ...base, dataMoldagem: d }).success, String(d)).toBe(false);
    }
  });

  it("hora fora de HH:MM é recusada", () => {
    for (const h of ["25:00", "8h30", "08:60"]) expect(MOLDAGEM_SCHEMA.safeParse({ ...base, horaMoldagem: h }).success, h).toBe(false);
  });

  it("fck precisa ser positivo", () => {
    for (const f of ["", "0", "-5", "abc", undefined]) expect(MOLDAGEM_SCHEMA.safeParse({ ...base, fckMpa: f }).success, String(f)).toBe(false);
  });

  it("idades: de 1 a 50, inteiros de 1 a 36500; sem idade, recusa", () => {
    expect(MOLDAGEM_SCHEMA.safeParse({ ...base, idades: [] }).success).toBe(false);
    expect(MOLDAGEM_SCHEMA.safeParse({ ...base, idades: undefined }).success).toBe(false);
    expect(MOLDAGEM_SCHEMA.safeParse({ ...base, idades: Array(51).fill("7") }).success).toBe(false);
    expect(MOLDAGEM_SCHEMA.safeParse({ ...base, idades: Array(50).fill("7") }).success).toBe(true);
    for (const i of ["0", "-1", "2,5", "abc", "", "36501"]) expect(MOLDAGEM_SCHEMA.safeParse({ ...base, idades: [i] }).success, i).toBe(false);
    expect(MOLDAGEM_SCHEMA.safeParse({ ...base, idades: ["36500"] }).success).toBe(true);
  });

  it("nota e observação têm teto", () => {
    expect(MOLDAGEM_SCHEMA.safeParse({ ...base, notaFiscal: "x".repeat(101) }).success).toBe(false);
    expect(MOLDAGEM_SCHEMA.safeParse({ ...base, observacao: "x".repeat(2001) }).success).toBe(false);
  });
});

describe("CORRECAO_SCHEMA e CANCELAMENTO_SCHEMA", () => {
  const { idades: _idades, ...semIdades } = base;
  const corr = { ...semIdades, moldagemId: ID, motivo: "  Data digitada errada ", idades: { "1": "7", "2": "28" } };

  it("aceita o cadastro com a idade de cada cilindro por número e o motivo", () => {
    const r = CORRECAO_SCHEMA.parse(corr);
    expect(r.motivo).toBe("Data digitada errada");
    expect(r.idades).toEqual({ "1": 7, "2": 28 });
    expect(r.fckMpa).toBe(30);
  });

  it("motivo é obrigatório e tem teto de 500 caracteres", () => {
    for (const m of ["", "   ", undefined]) expect(CORRECAO_SCHEMA.safeParse({ ...corr, motivo: m }).success, String(m)).toBe(false);
    expect(CORRECAO_SCHEMA.safeParse({ ...corr, motivo: "x".repeat(500) }).success).toBe(true);
    expect(CORRECAO_SCHEMA.safeParse({ ...corr, motivo: "x".repeat(501) }).success).toBe(false);
  });

  it("as regras do cadastro valem na correção: idade inteira, fck positivo, moldagem identificada", () => {
    expect(CORRECAO_SCHEMA.safeParse({ ...corr, idades: { "1": "0" } }).success).toBe(false);
    expect(CORRECAO_SCHEMA.safeParse({ ...corr, idades: {} }).success).toBe(false);
    expect(CORRECAO_SCHEMA.safeParse({ ...corr, idades: { a: "7" } }).success).toBe(false);
    expect(CORRECAO_SCHEMA.safeParse({ ...corr, fckMpa: "0" }).success).toBe(false);
    expect(CORRECAO_SCHEMA.safeParse({ ...corr, moldagemId: "x" }).success).toBe(false);
  });

  it("cancelamento: moldagem e motivo", () => {
    expect(CANCELAMENTO_SCHEMA.parse({ moldagemId: ID, motivo: " Cadastrada por engano " })).toEqual({ moldagemId: ID, motivo: "Cadastrada por engano" });
    expect(CANCELAMENTO_SCHEMA.safeParse({ moldagemId: ID, motivo: "" }).success).toBe(false);
    expect(CANCELAMENTO_SCHEMA.safeParse({ moldagemId: "x", motivo: "ok" }).success).toBe(false);
  });
});

describe("LIGACAO_SCHEMA", () => {
  it("cilindro, ficha e posição cp1 ou cp2", () => {
    expect(LIGACAO_SCHEMA.parse({ cilindroId: ID, fichaId: ID, posicao: "cp2" })).toEqual({ cilindroId: ID, fichaId: ID, posicao: "cp2" });
    expect(LIGACAO_SCHEMA.safeParse({ cilindroId: ID, fichaId: ID, posicao: "cp3" }).success).toBe(false);
    expect(LIGACAO_SCHEMA.safeParse({ cilindroId: "x", fichaId: ID, posicao: "cp1" }).success).toBe(false);
    expect(LIGACAO_SCHEMA.safeParse({ cilindroId: ID, fichaId: "", posicao: "cp1" }).success).toBe(false);
  });
});
