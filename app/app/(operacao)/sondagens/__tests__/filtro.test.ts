import { describe, it, expect } from "vitest";
import { lerFiltro } from "../filtro";

describe("lerFiltro (?tipo=&status=&rodovia=&km_de=&km_ate=&data_de=&data_ate=&executora=)", () => {
  it("lê período, executora e km em notação de estaca", () => {
    const r = lerFiltro({ data_de: "2026-03-01", data_ate: "2026-03-31", executora: " GeoBahia ", km_de: "50+000", km_ate: "60,5" });
    expect(r.filtro).toEqual({
      tipo: undefined, status: undefined, rodovia: undefined,
      kmDe: 50, kmAte: 60.5, dataDe: "2026-03-01", dataAte: "2026-03-31", executora: "GeoBahia", origemDado: undefined,
    });
    expect(r.avisos).toEqual([]);
  });

  it("km e data ilegíveis viram aviso visível em vez de sumir", () => {
    const r = lerFiltro({ km_de: "abc", km_ate: "-3", data_de: "31/03/2026" });
    expect(r.filtro.kmDe).toBeUndefined();
    expect(r.filtro.kmAte).toBeUndefined();
    expect(r.filtro.dataDe).toBeUndefined();
    expect(r.avisos).toEqual([
      "Km de “abc” não reconhecido (use 56+300 ou 56,300): filtro ignorado.",
      "Km até “-3” não reconhecido (use 56+300 ou 56,300): filtro ignorado.",
      "Data de “31/03/2026” inválida: filtro ignorado.",
    ]);
  });

  it("origem do dado: só valores conhecidos filtram", () => {
    expect(lerFiltro({ origem: "acervo_dnit" }).filtro.origemDado).toBe("acervo_dnit");
    expect(lerFiltro({ origem: "xyz" }).filtro.origemDado).toBeUndefined();
  });

  it("campos vazios não filtram nem avisam", () => {
    const r = lerFiltro({ km_de: "", data_de: "", executora: "  " });
    expect(Object.values(r.filtro).every((v) => v === undefined)).toBe(true);
    expect(r.avisos).toEqual([]);
  });
});
