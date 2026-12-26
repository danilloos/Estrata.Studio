import { describe, it, expect } from "vitest";
import { FICHA_CATALOG } from "@/lib/domain/ficha_catalogo";
import {
  FE_CODES_CONCRETO,
  IDADE_MAX_DIAS,
  MAX_CILINDROS_POR_MOLDAGEM,
  POSICOES_FICHA,
  STATUS_FICHA_ABERTA,
  STATUS_FICHA_TRAVA_LIGACAO,
  codigoCilindro,
  ancoraCilindro,
  dataPrevistaRompimento,
  etiquetaCilindro,
  opcoesDeLigacao,
  rotuloFichaRompimento,
  rotuloPosicao,
  urlDoCilindro,
  valoresParaFicha,
  type CilindroEtiqueta,
  type MoldagemEtiqueta,
} from "../moldagem";

const moldagem: MoldagemEtiqueta = {
  id: "11111111-1111-4111-8111-111111111111",
  codigo: "CPC-0001",
  peca_concretada: "Laje do bloco 3",
  data_moldagem: "2026-12-01",
  fck_mpa: 30,
  nota_fiscal: "NF 4521",
};
const BASE = "https://app.exemplo.com.br";
const cilindro: CilindroEtiqueta = { numero: 2, idade_prevista_dias: 28, data_prevista_rompimento: "2026-12-29" };

describe("limites e listas (espelham a migration)", () => {
  it("1 a 50 cilindros por moldagem; duas posições na ficha (cp1 e cp2)", () => {
    expect(MAX_CILINDROS_POR_MOLDAGEM).toBe(50);
    expect(POSICOES_FICHA).toEqual(["cp1", "cp2"]);
    expect(FE_CODES_CONCRETO).toEqual(["FE07", "FE08"]);
    expect(IDADE_MAX_DIAS).toBe(36500);
  });

  it("as posições são as colunas da tabela de corpos de prova das duas fichas", () => {
    for (const fe of FE_CODES_CONCRETO) {
      const campos = [...FICHA_CATALOG[fe].atributos, ...FICHA_CATALOG[fe].resultado_bruto];
      const tabela = campos.find((c) => c.tipo === "table_replicates");
      expect(tabela?.tableConfig?.cols, fe).toEqual([...POSICOES_FICHA]);
    }
  });

  it("ficha aberta aceita ligação; validada, reprovada e repetida travam", () => {
    expect(STATUS_FICHA_ABERTA).toEqual(["rascunho", "em_coleta", "em_ensaio"]);
    expect(STATUS_FICHA_TRAVA_LIGACAO).toEqual(["validado", "reprovado", "repetido"]);
  });
});

describe("codigoCilindro", () => {
  it("junta o código da moldagem e o número do cilindro", () => {
    expect(codigoCilindro("CPC-0001", 1)).toBe("CPC-0001-1");
    expect(codigoCilindro("CPC-0001", 12)).toBe("CPC-0001-12");
    expect(codigoCilindro("CPC-10000", 3)).toBe("CPC-10000-3");
  });
});

describe("dataPrevistaRompimento", () => {
  it("soma a idade, em dias, à data da moldagem", () => {
    expect(dataPrevistaRompimento("2026-12-01", 7)).toBe("2026-12-08");
    expect(dataPrevistaRompimento("2026-12-01", 28)).toBe("2026-12-29");
    expect(dataPrevistaRompimento("2026-12-01", 1)).toBe("2026-12-02");
  });

  it("passa por mês, ano e 29 de fevereiro sem erro de fuso", () => {
    expect(dataPrevistaRompimento("2026-12-31", 1)).toBe("2027-01-01");
    expect(dataPrevistaRompimento("2028-02-28", 1)).toBe("2028-02-29");
    expect(dataPrevistaRompimento("2027-02-28", 1)).toBe("2027-03-01");
  });

  it("data ou idade ilegível: null, nunca uma data inventada", () => {
    expect(dataPrevistaRompimento("", 7)).toBeNull();
    expect(dataPrevistaRompimento("01/12/2026", 7)).toBeNull();
    expect(dataPrevistaRompimento("2026-13-45", 7)).toBeNull();
    expect(dataPrevistaRompimento("2026-12-01", 0)).toBeNull();
    expect(dataPrevistaRompimento("2026-12-01", -3)).toBeNull();
    expect(dataPrevistaRompimento("2026-12-01", 2.5)).toBeNull();
    expect(dataPrevistaRompimento("2026-12-01", IDADE_MAX_DIAS + 1)).toBeNull();
  });
});

describe("etiquetaCilindro", () => {
  it("uma etiqueta por cilindro: código com número, QR que abre a moldagem no cilindro, data prevista pela soma", () => {
    const e = etiquetaCilindro({ moldagem, cilindro, concessionaria: "Concessionária Exemplo", obra: "Obra Exemplo", urlBase: BASE });
    expect(e.codigo).toBe("CPC-0001-2");
    expect(e.codigoMoldagem).toBe("CPC-0001");
    expect(e.qr).toBe(`${BASE}/concreto/${moldagem.id}#cilindro-2`);
    expect(e.concessionaria).toBe("Concessionária Exemplo");
    expect(e.obra).toBe("Obra Exemplo");
    expect(e.notaFiscal).toBe("NF 4521");
    expect(e.peca).toBe("Laje do bloco 3");
    expect(e.dataMoldagem).toBe("01/12/2026");
    expect(e.fck).toBe("30 MPa");
    expect(e.idadeDias).toBe(28);
    expect(e.dataPrevista).toBe("29/12/2026");
  });

  it("fck com casa decimal usa vírgula; concessionária ausente sai null", () => {
    const e = etiquetaCilindro({ moldagem: { ...moldagem, fck_mpa: 32.5 }, cilindro, concessionaria: null, obra: null, urlBase: BASE });
    expect(e.fck).toBe("32,5 MPa");
    expect(e.concessionaria).toBeNull();
    expect(e.obra).toBeNull();
  });

  it("vem do banco como texto (numeric): aceita string", () => {
    const e = etiquetaCilindro({ moldagem: { ...moldagem, fck_mpa: "40.00" }, cilindro, concessionaria: null, obra: null, urlBase: BASE });
    expect(e.fck).toBe("40 MPa");
  });

  it("sem nota fiscal ou caminhão, o campo sai null (a etiqueta não reserva linha)", () => {
    const e = etiquetaCilindro({ moldagem: { ...moldagem, nota_fiscal: null }, cilindro, concessionaria: null, obra: null, urlBase: BASE });
    expect(e.notaFiscal).toBeNull();
  });
});

describe("endereço do cilindro (QR da etiqueta)", () => {
  it("abre a moldagem e aponta o cilindro pelo número", () => {
    expect(ancoraCilindro(3)).toBe("cilindro-3");
    expect(urlDoCilindro(BASE, "abc", 3)).toBe(`${BASE}/concreto/abc#cilindro-3`);
  });

  it("barra no fim da origem não duplica", () => {
    expect(urlDoCilindro(`${BASE}/`, "abc", 1)).toBe(`${BASE}/concreto/abc#cilindro-1`);
  });
});

describe("rotuloPosicao", () => {
  it("cp1 e cp2 aparecem como CP 1 e CP 2", () => {
    expect(rotuloPosicao("cp1")).toBe("CP 1");
    expect(rotuloPosicao("cp2")).toBe("CP 2");
  });
});

describe("rotuloFichaRompimento", () => {
  it("dá nome simples às duas fichas de rompimento, sem a sigla sozinha", () => {
    expect(rotuloFichaRompimento("FE07")).toBe("Ficha de rompimento: compressão axial");
    expect(rotuloFichaRompimento("FE08")).toBe("Ficha de rompimento: tração na flexão");
    expect(rotuloFichaRompimento("FE02")).toBe("Ficha de rompimento");
  });
});

describe("opcoesDeLigacao (fichas que aceitam o cilindro)", () => {
  const cil = { moldagem_id: "m1", idade_prevista_dias: 28 };
  const ficha = (id: string, ocupadas: { posicao: "cp1" | "cp2"; moldagem_id: string; idade_prevista_dias: number }[]) => ({ id, ocupadas });

  it("ficha vazia oferece as duas posições, na ordem", () => {
    expect(opcoesDeLigacao(cil, [ficha("f1", [])])).toEqual([{ id: "f1", posicoesLivres: ["cp1", "cp2"] }]);
  });

  it("ficha com uma posição ocupada pela mesma moldagem e idade oferece só a outra", () => {
    const r = opcoesDeLigacao(cil, [ficha("f1", [{ posicao: "cp1", moldagem_id: "m1", idade_prevista_dias: 28 }])]);
    expect(r).toEqual([{ id: "f1", posicoesLivres: ["cp2"] }]);
  });

  it("ficha cheia, ou com cilindro de outra moldagem ou de outra idade, não aparece", () => {
    const cheia = ficha("cheia", [
      { posicao: "cp1", moldagem_id: "m1", idade_prevista_dias: 28 },
      { posicao: "cp2", moldagem_id: "m1", idade_prevista_dias: 28 },
    ]);
    const outraMoldagem = ficha("om", [{ posicao: "cp1", moldagem_id: "m2", idade_prevista_dias: 28 }]);
    const outraIdade = ficha("oi", [{ posicao: "cp1", moldagem_id: "m1", idade_prevista_dias: 7 }]);
    expect(opcoesDeLigacao(cil, [cheia, outraMoldagem, outraIdade])).toEqual([]);
  });
});

describe("valoresParaFicha", () => {
  const dados = { data_moldagem: "2026-12-01", fck_mpa: 30, idade_prevista_dias: 7 };

  it("FE07: data da moldagem, idade e fck de projeto", () => {
    expect(valoresParaFicha("FE07", dados)).toEqual({
      atributos: { fck_projeto_mpa: 30 },
      resultado_bruto: { data_moldagem: "2026-12-01", idade_dias: 7 },
    });
  });

  it("FE08: data da moldagem e idade; o fck não entra (a ficha pede a resistência à tração)", () => {
    expect(valoresParaFicha("FE08", dados)).toEqual({
      atributos: {},
      resultado_bruto: { data_moldagem: "2026-12-01", idade_dias: 7 },
    });
  });

  it("aceita o código em minúsculas; outra ficha: null", () => {
    expect(valoresParaFicha("fe07", dados)?.atributos).toEqual({ fck_projeto_mpa: 30 });
    expect(valoresParaFicha("FE17", dados)).toBeNull();
  });

  it("fck vindo como texto do banco vira número", () => {
    expect(valoresParaFicha("FE07", { ...dados, fck_mpa: "25.50" })?.atributos).toEqual({ fck_projeto_mpa: 25.5 });
  });

  it("os nomes devolvidos existem nas fichas (atributos e resultado bruto) e não mudam o cálculo", () => {
    const v = valoresParaFicha("FE07", dados)!;
    const spec = FICHA_CATALOG.FE07;
    for (const nome of Object.keys(v.atributos)) expect(spec.atributos.map((c) => c.name)).toContain(nome);
    for (const nome of Object.keys(v.resultado_bruto)) expect(spec.resultado_bruto.map((c) => c.name)).toContain(nome);
    const v8 = valoresParaFicha("FE08", dados)!;
    for (const nome of Object.keys(v8.resultado_bruto)) expect(FICHA_CATALOG.FE08.resultado_bruto.map((c) => c.name)).toContain(nome);
  });
});
