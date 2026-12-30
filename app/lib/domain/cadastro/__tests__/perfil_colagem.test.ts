import { describe, it, expect } from "vitest";
import { lerColagem } from "../perfil_colagem";

const T = "\t";

describe("lerColagem: formatos aceitos", () => {
  it("lê tabulação com vírgula decimal (copiado do Excel)", () => {
    const r = lerColagem(`20,000${T}100,5${T}0\n20,200${T}101${T}`);
    expect(r.erros).toBe(0);
    expect(r.linhas).toEqual([
      { linha: 1, km: 20, cota: 100.5, compCurvaM: 0, erro: null },
      { linha: 2, km: 20.2, cota: 101, compCurvaM: 0, erro: null },
    ]);
  });

  it("lê ponto e vírgula com ponto decimal", () => {
    const r = lerColagem("20.000;100.5;80\n20.200;101;0");
    expect(r.erros).toBe(0);
    expect(r.linhas.map((l) => [l.km, l.cota, l.compCurvaM])).toEqual([
      [20, 100.5, 80],
      [20.2, 101, 0],
    ]);
  });

  it("ignora a primeira linha quando ela é cabeçalho (nenhuma célula é número)", () => {
    const r = lerColagem(`km${T}cota${T}comprimento da curva\n20,0${T}100${T}0`);
    expect(r.linhas).toHaveLength(1);
    expect(r.linhas[0]).toMatchObject({ linha: 1, km: 20, cota: 100 });
  });

  it("linha vazia é ignorada e não gasta número de linha", () => {
    const r = lerColagem(`20${T}100\n\n   \n20,2${T}101\n`);
    expect(r.linhas.map((l) => l.linha)).toEqual([1, 2]);
    expect(r.erros).toBe(0);
  });

  it("comprimento da curva em branco vale zero; aceita CRLF", () => {
    const r = lerColagem(`20${T}100\r\n21${T}101${T}\r\n`);
    expect(r.linhas.map((l) => l.compCurvaM)).toEqual([0, 0]);
  });

  it("texto vazio não tem linha nenhuma", () => {
    expect(lerColagem("  \n ")).toEqual({ linhas: [], erros: 0 });
  });
});

describe("lerColagem: motivo por linha", () => {
  it("km repetido aponta a primeira linha", () => {
    const r = lerColagem(`20${T}100\n20,0${T}101`);
    expect(r.erros).toBe(1);
    expect(r.linhas[1].erro).toBe("km repetido (já na linha 1)");
    expect(r.linhas[0].erro).toBeNull();
  });

  it("cota ausente", () => {
    const r = lerColagem(`20${T}${T}0`);
    expect(r.linhas[0].erro).toBe("cota ausente");
  });

  it("linha com um valor só: cota ausente", () => {
    expect(lerColagem("20").linhas[0].erro).toBe("cota ausente");
  });

  it("km ausente", () => {
    expect(lerColagem(`${T}100${T}0`).linhas[0].erro).toBe("km ausente");
  });

  it("comprimento negativo", () => {
    expect(lerColagem(`20${T}100${T}-5`).linhas[0].erro).toBe("comprimento da curva negativo");
  });

  it("texto no lugar de número, em cada coluna", () => {
    const r = lerColagem(`20${T}100\nabc${T}100\n21${T}cem\n22${T}100${T}longa`);
    expect(r.linhas.map((l) => l.erro)).toEqual([
      null,
      "km não é número",
      "cota não é número",
      "comprimento da curva não é número",
    ]);
    expect(r.erros).toBe(3);
  });

  it("milhar com ponto e vírgula decimal não é aceito em silêncio: vira erro", () => {
    expect(lerColagem(`1.234,5${T}100`).linhas[0].erro).toBe("km não é número");
  });

  it("coluna a mais é erro", () => {
    expect(lerColagem(`20${T}100${T}0${T}x`).linhas[0].erro).toBe("colunas demais (use km, cota e comprimento da curva)");
  });

  it("km fora do trecho, quando o trecho é informado, usa vírgula na frase", () => {
    const r = lerColagem(`20,5${T}100`, { kmIni: 20, kmFim: 20.4 });
    expect(r.linhas[0].erro).toBe("km fora do trecho (20,000 a 20,400)");
    expect(lerColagem(`20,4${T}100`, { kmIni: 20, kmFim: 20.4 }).erros).toBe(0);
  });

  it("uma linha errada conta como erro, as boas seguem lidas", () => {
    const r = lerColagem(`20${T}100\n21${T}\n22${T}102`);
    expect(r.erros).toBe(1);
    expect(r.linhas[2]).toMatchObject({ km: 22, cota: 102, erro: null });
  });
});
