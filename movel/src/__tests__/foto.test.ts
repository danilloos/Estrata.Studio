import { describe, expect, it } from "vitest";
import { linhasDaEstampa, marcaDaEstampa } from "../foto";
import { codigoProvisorio, novaJanela, type FormJanela } from "../janela";

const ID = "00000000-0000-4000-8000-000000000001";
const FOTO = { id: "00000000-0000-4000-8000-000000000002", tiradaEm: "2027-01-01T01:07:00.000Z" };
const form: FormJanela = { ...novaJanela(ID, { id: ID, rodovias: ["BR-000/BA"] }, new Date(0)), km: "12,3" };

describe("estampa da foto", () => {
  it("traz a hora de Brasília, o local, a posição, o ensaio e o responsável", () => {
    const comPosicao = { ...form, ponto: { latitude: -12.654321, longitude: -39.1, precisaoM: 5 } };
    expect(linhasDaEstampa(comPosicao, FOTO, "Fiscal de Pista")).toEqual([
      "31/12/2026 22:07 (Brasília)",
      "BR-000/BA km 12+300",
      "Local -12.654321, -39.100000",
      `Janela de pavimento ${codigoProvisorio("janela", ID)}`,
      "Responsável: Fiscal de Pista",
    ]);
  });

  it("sem posição ou com km por preencher, diz o que falta em vez de inventar", () => {
    const linhas = linhasDaEstampa({ ...form, km: "" }, FOTO, "Fiscal");
    expect(linhas[1]).toBe("BR-000/BA km por informar");
    expect(linhas[2]).toBe("Sem localização");
  });
});

describe("logo da estampa", () => {
  const SITE = "https://site.exemplo.invalid";
  const publico = "/api/arquivos/publico/tenant-logos/a/b.png?v=1";

  it("usa a da concessão; sem ela, a do cliente; o nome da concessão vai junto para quando não há imagem", () => {
    expect(marcaDaEstampa({ nome: "Concessão A", logoUrl: publico }, "/x.png", SITE)).toEqual({ nome: "Concessão A", logo: SITE + publico });
    expect(marcaDaEstampa({ nome: "Concessão A", logoUrl: null }, `${SITE}/x.png`, SITE).logo).toBe(`${SITE}/x.png`);
    expect(marcaDaEstampa({ nome: "Concessão A", logoUrl: null }, null, SITE)).toEqual({ nome: "Concessão A", logo: null });
  });

  it("só baixa logo do próprio site", () => {
    for (const fora of ["https://outro.invalid/x.png", "//outro.invalid/x.png", `${SITE}.outro.invalid/x.png`, "file:///x"]) {
      expect(marcaDaEstampa({ nome: "A", logoUrl: fora }, null, SITE).logo).toBeNull();
    }
  });
});
