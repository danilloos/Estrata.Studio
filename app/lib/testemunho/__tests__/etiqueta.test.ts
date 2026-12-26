import { describe, it, expect } from "vitest";
import { etiquetaCadastrada, etiquetaReservada } from "../etiqueta";

describe("etiqueta reservada antes do campo", () => {
  it("só o código e o QR; km, sentido, faixa e data ficam em branco para escrever à mão", () => {
    expect(etiquetaReservada("CP-0007")).toEqual({
      codigo: "CP-0007",
      qr: "CP-0007",
      km: null,
      sentido: null,
      faixa: null,
      data: null,
    });
  });
});

describe("etiqueta de testemunho já cadastrado (reimpressão)", () => {
  it("sai preenchida: km no formato da rodovia, sentido, faixa e data legíveis", () => {
    expect(
      etiquetaCadastrada({ codigo: "CP-0007", km: 123.4, pav_sentido: "decrescente", pav_faixa: "faixa_2", data: "2026-12-20" }),
    ).toEqual({ codigo: "CP-0007", qr: "CP-0007", km: "123+400", sentido: "Decrescente", faixa: "Faixa 2", data: "20/12/2026" });
  });
  it("acostamento e data com hora", () => {
    const e = etiquetaCadastrada({ codigo: "CP-0008", km: 0, pav_sentido: "crescente", pav_faixa: "acostamento", data: "2026-12-20T15:00:00Z" });
    expect(e).toMatchObject({ km: "0+000", sentido: "Crescente", faixa: "Acostamento", data: "20/12/2026" });
  });
  it("campo ainda não preenchido no cadastro fica em branco, não quebra", () => {
    expect(etiquetaCadastrada({ codigo: "CP-0009", km: null, pav_sentido: null, pav_faixa: null, data: null })).toEqual({
      codigo: "CP-0009",
      qr: "CP-0009",
      km: null,
      sentido: null,
      faixa: null,
      data: null,
    });
  });
  it("valor fora da lista não vira texto inventado", () => {
    expect(etiquetaCadastrada({ codigo: "CP-0010", km: 1, pav_sentido: "ambos", pav_faixa: "central", data: null })).toMatchObject({
      sentido: null,
      faixa: null,
    });
  });
});
