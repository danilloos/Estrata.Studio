import { describe, it, expect } from "vitest";
import { etiquetaCadastrada, etiquetaReservada } from "../etiqueta";

const ORIGEM = { concessionaria: "Concessionária Exemplo", rodovias: ["BR-101/ES", "BR-262/ES"] };

describe("etiqueta reservada antes do campo", () => {
  it("código, QR e concessionária; rodovias para marcar; km, sentido, faixa e data em branco para escrever à mão", () => {
    expect(etiquetaReservada("CPA-0007", ORIGEM)).toEqual({
      codigo: "CPA-0007",
      qr: "CPA-0007",
      concessionaria: "Concessionária Exemplo",
      rodovia: null,
      rodoviasMarcar: ["BR-101/ES", "BR-262/ES"],
      km: null,
      sentido: null,
      faixa: null,
      data: null,
    });
  });
  it("concessão de uma rodovia só: sai impressa, sem opção a marcar", () => {
    expect(etiquetaReservada("CPA-0007", { ...ORIGEM, rodovias: ["BR-101/ES"] })).toMatchObject({ rodovia: "BR-101/ES", rodoviasMarcar: [] });
  });
  it("até quatro rodovias cabem para marcar; sem malha ou com mais de quatro, linha em branco", () => {
    expect(etiquetaReservada("CPA-0007", { ...ORIGEM, rodovias: ["A", "B", "C", "D"] }).rodoviasMarcar).toHaveLength(4);
    for (const rodovias of [[], ["A", "B", "C", "D", "E"]]) {
      expect(etiquetaReservada("CPA-0007", { ...ORIGEM, rodovias })).toMatchObject({ rodovia: null, rodoviasMarcar: [] });
    }
  });
});

describe("etiqueta de testemunho já cadastrado (reimpressão)", () => {
  const BASE = { concessionaria: "Concessionária Exemplo", rodovia: "BR-101/ES" };
  it("sai preenchida: concessionária, rodovia, km no formato da rodovia, sentido, faixa e data legíveis", () => {
    expect(
      etiquetaCadastrada({ ...BASE, codigo: "CPA-0007", km: 123.4, pav_sentido: "decrescente", pav_faixa: "faixa_2", data: "2026-12-20" }),
    ).toEqual({
      codigo: "CPA-0007",
      qr: "CPA-0007",
      concessionaria: "Concessionária Exemplo",
      rodovia: "BR-101/ES",
      rodoviasMarcar: [],
      km: "123+400",
      sentido: "Decrescente",
      faixa: "Faixa 2",
      data: "20/12/2026",
    });
  });
  it("acostamento e data com hora", () => {
    const e = etiquetaCadastrada({ ...BASE, codigo: "CP-0008", km: 0, pav_sentido: "crescente", pav_faixa: "acostamento", data: "2026-12-20T15:00:00Z" });
    expect(e).toMatchObject({ km: "0+000", sentido: "Crescente", faixa: "Acostamento", data: "20/12/2026" });
  });
  it("campo ainda não preenchido no cadastro fica em branco, não quebra", () => {
    expect(
      etiquetaCadastrada({ concessionaria: null, rodovia: null, codigo: "CP-0009", km: null, pav_sentido: null, pav_faixa: null, data: null }),
    ).toEqual({
      codigo: "CP-0009",
      qr: "CP-0009",
      concessionaria: null,
      rodovia: null,
      rodoviasMarcar: [],
      km: null,
      sentido: null,
      faixa: null,
      data: null,
    });
  });
  it("valor fora da lista não vira texto inventado", () => {
    expect(etiquetaCadastrada({ ...BASE, codigo: "CP-0010", km: 1, pav_sentido: "ambos", pav_faixa: "central", data: null })).toMatchObject({
      sentido: null,
      faixa: null,
    });
  });
});
