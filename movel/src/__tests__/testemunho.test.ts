import { describe, expect, it } from "vitest";
import { codigoProvisorio, novaCamada } from "../registro";
import { codigoDaPeca, codigoDoQr, comBarras, letraDaCamada, novoTestemunho, paraTestemunho, passoDoErro, primeiroPassoComErro, type FormTestemunho } from "../testemunho";

const G = (n: number) => `00000000-0000-4000-8000-00000000000${n}`;
const INICIO = new Date("2026-12-30T12:00:00.000Z");
const EXTRAIDO = "2026-12-30T12:10:00.000Z";
const FECHADO = "2026-12-30T12:40:00.000Z";

function cheio(): FormTestemunho {
  return {
    ...novoTestemunho(G(1), { id: G(5), rodovias: ["BR-000/BA"] }, INICIO),
    km: "12+300",
    pavSentido: "crescente",
    pavFaixa: "faixa_1",
    pavPista: "principal",
    pavTipoPista: "simples",
    extraidoEm: EXTRAIDO,
    etiqueta: "mao",
    camadas: [
      { ...novaCamada(G(2)), funcao: "revestimento", materialCod: "concreto_asfaltico", espessuraCm: "5" },
      { ...novaCamada(G(3)), funcao: "base", materialCod: "brita_graduada", espessuraCm: "15" },
    ],
    fotos: [{ id: G(4), tiradaEm: EXTRAIDO }],
    furo: "aberto",
  };
}
const erros = (f: FormTestemunho) => {
  const r = paraTestemunho(f);
  return r.ok ? {} : r.erros;
};

describe("QR da etiqueta reservada", () => {
  it("aceita o código da etiqueta, nova ou anterior à troca do prefixo", () => {
    expect(codigoDoQr("CPA-0007")).toBe("CPA-0007");
    expect(codigoDoQr(" cp-0003\n")).toBe("CP-0003");
    expect(codigoDoQr("CPA-12345")).toBe("CPA-12345");
  });

  it("recusa QR de outra coisa, inclusive o de uma camada já serrada", () => {
    for (const texto of ["", "https://example.com/CPA-0007", "CPA-0007-A", "CPA-007", "CP-0003 CP-0004"]) expect(codigoDoQr(texto)).toBeNull();
  });
});

describe("formulário do testemunho", () => {
  it("cheio vira duas operações: os dados e, depois das fotos, a conclusão", () => {
    const r = paraTestemunho(cheio());
    if (!r.ok) throw new Error(JSON.stringify(r.erros));
    expect(r.op).toMatchObject({
      kind: "testemunho_dados",
      sondagemId: G(1),
      projetoId: G(5),
      km: 12.3,
      registradoEm: INICIO.toISOString(),
      codigoProvisorio: codigoProvisorio("testemunho", G(1)),
    });
    expect(r.op).not.toHaveProperty("codigoReservado", expect.anything());
    expect(r.op).toHaveProperty("camadas.length", 2);
    expect(r.conclusao).toEqual({ kind: "testemunho_concluir", sondagemId: G(1), extraidoEm: EXTRAIDO });
  });

  it("furo fechado leva a hora e o material; aberto não leva nada do fechamento", () => {
    const r = paraTestemunho({ ...cheio(), furo: "fechado", tapadoEm: FECHADO, tapamentoMaterial: " Mistura a frio " });
    expect(r.ok && r.conclusao).toMatchObject({ tapadoEm: FECHADO, tapamentoMaterial: "Mistura a frio" });
    const aberto = paraTestemunho({ ...cheio(), furo: "aberto", tapadoEm: FECHADO, tapamentoMaterial: "x" });
    expect(aberto.ok && aberto.conclusao).not.toHaveProperty("tapadoEm", FECHADO);
  });

  it("furo fechado sem material, ou antes da extração, é apontado", () => {
    expect(erros({ ...cheio(), furo: "fechado", tapadoEm: FECHADO })).toEqual({ tapamentoMaterial: "Informe o material usado para fechar o furo." });
    expect(erros({ ...cheio(), furo: "fechado", tapadoEm: INICIO.toISOString(), tapamentoMaterial: "x" })).toHaveProperty("tapadoEm");
  });

  it("etiqueta do escritório pede o código, em maiúsculas e sem espaço; escrito à mão não leva código", () => {
    const f: FormTestemunho = { ...cheio(), etiqueta: "reservada", codigoReservado: " cpa-0007 " };
    const r = paraTestemunho(f);
    expect(r.ok && r.op).toMatchObject({ codigoReservado: "CPA-0007" });
    expect(codigoDaPeca(f)).toBe("CPA-0007");
    expect(erros({ ...f, codigoReservado: " " })).toEqual({ codigoReservado: "Digite o código que está na etiqueta." });
    expect(codigoDaPeca({ ...f, etiqueta: "mao" })).toBe(codigoProvisorio("testemunho", G(1)));
    const mao = paraTestemunho({ ...f, etiqueta: "mao" });
    expect(mao.ok && mao.op).not.toHaveProperty("codigoReservado", "CPA-0007");
  });

  it("dados de produção são opcionais; a data é escrita como no Brasil e conferida", () => {
    const r = paraTestemunho({ ...cheio(), dataCamada: "12/03/2026", cargaNotaFiscal: "NF 1", tracoDosagem: "T-2" });
    expect(r.ok && r.op).toMatchObject({ dataCamada: "2026-03-12", cargaNotaFiscal: "NF 1", tracoDosagem: "T-2" });
    for (const dataCamada of ["31/02/2026", "12/3", "2026-03-12"]) {
      expect(erros({ ...cheio(), dataCamada })).toEqual({ dataCamada: "Escreva a data assim: 12/03/2026." });
    }
  });

  it("a data ganha as barras sozinha, e apagar não trava nelas", () => {
    expect(["1", "12", "120", "1203", "12032", "12032026", "120320269", "12/", "12/03/"].map(comBarras)).toEqual([
      "1", "12", "12/0", "12/03", "12/03/2", "12/03/2026", "12/03/2026", "12", "12/03",
    ]);
  });

  it("sem a foto da peça na pista não salva", () => {
    expect(erros({ ...cheio(), fotos: [] })).toEqual({ fotos: "Tire a foto da peça na pista. Sem ela, o sistema não aceita a extração." });
  });

  it("vazio diz em português o que falta, e cada falta cai num dos cinco passos", () => {
    const e = erros(novoTestemunho(G(1), { id: G(5), rodovias: ["BR-000/BA"] }, INICIO));
    expect(Object.keys(e).sort()).toEqual(
      ["camadas", "etiqueta", "extraidoEm", "fotos", "furo", "km", "pavFaixa", "pavPista", "pavSentido", "pavTipoPista"].sort(),
    );
    const passos = Object.keys(e).map(passoDoErro);
    expect(passos).toEqual([...passos].sort());
    for (const frase of Object.values(e)) expect(frase).not.toMatch(/invalid|expected|too small|required|option/i);
    expect(["km", "lado", "extraidoEm", "codigoReservado", "camadas.1.espessuraCm", "dataCamada", "fotos", "tapadoEm", "furo"].map(passoDoErro)).toEqual([
      0, 0, 1, 1, 2, 2, 3, 4, 4,
    ]);
  });

  it("abre no primeiro passo com falta; completo, abre no último", () => {
    expect(primeiroPassoComErro(erros({ ...cheio(), fotos: [], furo: "" }))).toBe(3);
    expect(primeiroPassoComErro({})).toBe(4);
  });

  it("cada camada tem a letra da peça serrada", () => {
    expect([0, 1, 25].map(letraDaCamada)).toEqual(["A", "B", "Z"]);
  });
});
