import { describe, it, expect } from "vitest";
import { divergenciasDoCilindro, descreverMudanca, type RegistroHistorico } from "../divergencia";

const cad = { numero: 1, data_moldagem: "2026-12-05", fck_mpa: 35, idade_prevista_dias: 28 };
const ficha = { status: "validado", data_moldagem: "2026-12-01", idade_dias: 28, fck_mpa: 30 };

const corr = (feito_em: string, motivo: string, antes: Record<string, unknown>, depois: Record<string, unknown>): RegistroHistorico => ({
  tipo: "correcao",
  motivo,
  antes,
  depois,
  feito_em,
  feito_por: null,
});

describe("divergenciasDoCilindro", () => {
  it("sem correção no histórico, não marca nada, mesmo com valores diferentes (o cadastro nasceu assim)", () => {
    expect(divergenciasDoCilindro(cad, ficha, [])).toEqual([]);
  });

  it("marca só o campo que uma correção mudou e que hoje difere da ficha", () => {
    const h = [corr("2026-12-06T10:00:00Z", "Data digitada errada", { data_moldagem: "2026-12-01" }, { data_moldagem: "2026-12-05" })];
    const r = divergenciasDoCilindro(cad, ficha, h);
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ campo: "data", cadastro: "05/12/2026", ficha: "01/12/2026", motivo: "Data digitada errada" });
  });

  it("fck e idade também; usa o motivo da última correção de cada campo", () => {
    const h = [
      corr("2026-12-06T10:00:00Z", "Primeiro motivo", { fck_mpa: 30 }, { fck_mpa: 32 }),
      corr("2026-12-07T10:00:00Z", "Segundo motivo", { fck_mpa: 32, idades: { "1": 28 } }, { fck_mpa: 35, idades: { "1": 7 } }),
    ];
    const r = divergenciasDoCilindro({ ...cad, idade_prevista_dias: 7 }, ficha, h);
    expect(r.map((d) => d.campo).sort()).toEqual(["fck", "idade"]);
    expect(r.find((d) => d.campo === "fck")).toMatchObject({ cadastro: "35 MPa", ficha: "30 MPa", motivo: "Segundo motivo" });
    expect(r.find((d) => d.campo === "idade")).toMatchObject({ cadastro: "7 dias", ficha: "28 dias" });
  });

  it("a ordem do histórico recebido não muda a escolha: vale a data mais nova", () => {
    const h = [
      corr("2026-12-07T10:00:00Z", "Novo", { fck_mpa: 32 }, { fck_mpa: 35 }),
      corr("2026-12-06T10:00:00Z", "Velho", { fck_mpa: 30 }, { fck_mpa: 32 }),
    ];
    expect(divergenciasDoCilindro(cad, ficha, h)[0]?.motivo).toBe("Novo");
  });

  it("campo corrigido que voltou a bater com a ficha não é divergência", () => {
    const h = [corr("2026-12-06T10:00:00Z", "Voltou", { fck_mpa: 30 }, { fck_mpa: 35 })];
    expect(divergenciasDoCilindro({ ...cad, fck_mpa: 30 }, ficha, h)).toEqual([]);
  });

  it("correção de outro cilindro (idade) ou de outro campo (peça) não marca este", () => {
    const h = [
      corr("2026-12-06T10:00:00Z", "Idade do 2", { idades: { "2": 7 } }, { idades: { "2": 14 } }),
      corr("2026-12-06T11:00:00Z", "Peça", { peca_concretada: "A" }, { peca_concretada: "B" }),
    ];
    expect(divergenciasDoCilindro(cad, ficha, h)).toEqual([]);
  });

  it("ficha sem o valor (FE08 não guarda fck) não marca esse campo", () => {
    const h = [corr("2026-12-06T10:00:00Z", "fck", { fck_mpa: 30 }, { fck_mpa: 35 })];
    expect(divergenciasDoCilindro(cad, { ...ficha, fck_mpa: null }, h)).toEqual([]);
  });

  it("cancelamento no histórico não conta como correção", () => {
    const h: RegistroHistorico[] = [
      { tipo: "cancelamento", motivo: "Erro", antes: { cancelada: false }, depois: { cancelada: true }, feito_em: "2026-12-06T10:00:00Z", feito_por: null },
    ];
    expect(divergenciasDoCilindro(cad, ficha, h)).toEqual([]);
  });

  it("ficha decidida: o aviso diz que a ficha não muda; ficha aberta: manda conferir e atualizar", () => {
    const h = [corr("2026-12-06T10:00:00Z", "Data errada", { data_moldagem: "2026-12-01" }, { data_moldagem: "2026-12-05" })];
    const decidida = divergenciasDoCilindro(cad, ficha, h)[0]!;
    expect(decidida.aviso).toContain("A ficha não muda");
    expect(decidida.aviso).toContain("Data errada");
    const aberta = divergenciasDoCilindro(cad, { ...ficha, status: "em_ensaio" }, h)[0]!;
    expect(aberta.aviso).toContain("Confira e atualize a ficha");
    expect(aberta.aviso).not.toContain("não muda");
  });
});

describe("descreverMudanca", () => {
  it("diz em palavras o que mudou, de e para", () => {
    const r = corr(
      "2026-12-06T10:00:00Z",
      "x",
      { peca_concretada: "Laje A", data_moldagem: "2026-12-01", fck_mpa: 30, nota_fiscal: null, idades: { "1": 7, "2": 28 } },
      { peca_concretada: "Laje B", data_moldagem: "2026-12-05", fck_mpa: 35, nota_fiscal: "NF 9", idades: { "1": 7, "2": 14 } }
    );
    expect(descreverMudanca(r)).toEqual([
      "Peça concretada: de Laje A para Laje B",
      "Data da moldagem: de 01/12/2026 para 05/12/2026",
      "fck: de 30 MPa para 35 MPa",
      "Nota fiscal ou caminhão: de vazio para NF 9",
      "Idade do cilindro 2: de 28 dias para 14 dias",
    ]);
  });

  it("cancelamento vira uma frase só", () => {
    expect(
      descreverMudanca({ tipo: "cancelamento", motivo: "x", antes: { cancelada: false }, depois: { cancelada: true }, feito_em: "2026-12-06T10:00:00Z", feito_por: null })
    ).toEqual(["Moldagem cancelada"]);
  });
});
