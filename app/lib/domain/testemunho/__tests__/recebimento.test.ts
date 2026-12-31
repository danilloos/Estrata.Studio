import { describe, expect, it } from "vitest";
import { contagemDoRecebimento, exigeFoto, foiConferida, pecaDoQr, situacaoDoEnvio, SITUACAO_PECA_ROTULO, SITUACOES_PECA } from "../recebimento";

describe("situação da peça", () => {
  it("toda situação tem rótulo; só a danificada exige foto", () => {
    for (const s of SITUACOES_PECA) expect(SITUACAO_PECA_ROTULO[s]).toBeTruthy();
    expect(SITUACOES_PECA.filter(exigeFoto)).toEqual(["trincada", "quebrada", "desagregada"]);
  });

  it("peça que não chegou ainda pode ser recebida: não conta como conferida", () => {
    expect(foiConferida("integra")).toBe(true);
    expect(foiConferida("quebrada")).toBe(true);
    expect(foiConferida("nao_chegou")).toBe(false);
    expect(foiConferida(undefined)).toBe(false);
  });
});

describe("situacaoDoEnvio", () => {
  const de = (situacoes: (Parameters<typeof foiConferida>[0])[], cancelado = false) => situacaoDoEnvio(cancelado, contagemDoRecebimento(situacoes));

  it("sai das peças: nada marcado, parte, tudo, com falta e nada chegou", () => {
    expect(de([undefined, undefined])).toBe("despachado");
    expect(de(["integra", undefined])).toBe("em_recebimento");
    expect(de(["nao_chegou", undefined])).toBe("em_recebimento");
    expect(de(["integra", "quebrada"])).toBe("recebido");
    expect(de(["integra", "nao_chegou"])).toBe("recebido_com_falta");
    expect(de(["nao_chegou", "nao_chegou"])).toBe("nao_chegou");
  });

  it("cancelado vence; envio sem peça não vira recebido", () => {
    expect(de([], true)).toBe("cancelado");
    expect(de([])).toBe("despachado");
  });
});

describe("pecaDoQr", () => {
  const pecas = [{ codigo: "CPA-0001", codigoProvisorio: null }, { codigo: "CPA-0002", codigoProvisorio: "T-7K2M9Q" }];
  it("acha pelo código da etiqueta, com espaço ou minúscula", () => {
    expect(pecaDoQr(" cpa-0002 ", pecas)).toBe(pecas[1]);
  });
  it("acha pelo código do celular, e o definitivo de outra peça vence", () => {
    expect(pecaDoQr("t-7k2m9q", pecas)).toBe(pecas[1]);
    const trocado = [{ codigo: "CPA-0001", codigoProvisorio: "CPA-0002" }, pecas[1]];
    expect(pecaDoQr("CPA-0002", trocado)).toBe(pecas[1]);
  });
  it("código de fora do envio não casa, nem por pedaço", () => {
    expect(pecaDoQr("CPA-0003", pecas)).toBeNull();
    expect(pecaDoQr("CPA-000", pecas)).toBeNull();
    expect(pecaDoQr("", pecas)).toBeNull();
  });
});
