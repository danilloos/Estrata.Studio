/** 0259: o bloco da assinatura é a última coisa do laudo, também quando há página de tabelas. */
import { describe, expect, it } from "vitest";
import { FichaPdfDocument } from "../FichaPdfDocument";
import { FE17_CAP_50_70 } from "@/lib/domain/ficha_catalogo/FE17_cap_50_70";
import { getSpec } from "@/lib/domain/ficha_catalogo/_helpers";
import type { FichaDetalheRow } from "@/lib/ficha/schema";

const ficha = { id: "f1", fe_code: "FE17", codigo_exibicao: "PCS-1", status: "validado", versao: 1, atributos: {}, resultado_bruto: {}, resultado_calc: {}, unidade: "U", obra: "Obra Exemplo", estaca_km: "1", contrato: "C", data_coleta: "2031-08-01", data_ensaio: "2031-08-01" } as unknown as FichaDetalheRow;
const assinatura = { pares: [{ rotulo: "Assinado por", valor: "Pessoa Exemplo" }], nota: "Assinado eletronicamente." };
const texto = (p: Partial<Parameters<typeof FichaPdfDocument>[0]> = {}) =>
  JSON.stringify(FichaPdfDocument({ tenantNome: "Concessionária Exemplo", spec: FE17_CAP_50_70, ficha, ...p }));

describe("assinatura no laudo", () => {
  it("vem depois dos detalhes, uma vez", () => {
    const t = texto({ assinatura });
    expect(t.split("Assinatura eletrônica")).toHaveLength(2);
    expect(t.indexOf("Assinatura eletrônica")).toBeGreaterThan(t.indexOf("Detalhes do ensaio"));
    expect(t).toContain("Pessoa Exemplo");
    expect(t).toContain("Assinado eletronicamente.");
  });

  it("com tabelas no fim do laudo, vem depois delas", () => {
    const spec = getSpec("FE21")!;
    const t = texto({ spec, assinatura, ficha: { ...ficha, resultado_bruto: { registros: [{ caminhao_placa: "AAA0A00" }] } } as unknown as FichaDetalheRow });
    expect(t).toContain("landscape");
    expect(t.split("Assinatura eletrônica")).toHaveLength(2);
    expect(t.indexOf("Assinatura eletrônica")).toBeGreaterThan(t.indexOf("landscape"));
  });

  it("sem assinatura, sem bloco", () => {
    expect(texto()).not.toContain("Assinatura eletrônica");
  });
});
