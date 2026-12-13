/**
 * Inventário de ganchos por FE (auditoria de modularidade, A7).
 * Criar uma FE nova exige decidir, para cada gancho opcional, se ela entra ou
 * não. Este teste congela a decisão atual: FE nova com gancho a mais ou a menos
 * quebra aqui e obriga a atualizar a lista consciente.
 */
import { describe, it, expect } from "vitest";
import { FICHA_CATALOG, listFeCodes } from "./index";
import { FES_EXCEL_GENERICO } from "@/lib/export/excel/generico";
import { ENSAIO_CATALOGO } from "@/lib/domain/ensaio_catalogo";

const unicos = (a: Iterable<string>) => [...new Set(a)].sort();

describe("ganchos por FE", () => {
  it("todo código do catálogo é listado por listFeCodes", () => {
    expect(unicos(listFeCodes())).toEqual(unicos(Object.keys(FICHA_CATALOG)));
  });

  it("FEs com exportação Excel", () => {
    expect(unicos(FES_EXCEL_GENERICO)).toEqual([
      "FE02", "FE07", "FE08", "FE09", "FE12", "FE14", "FE15", "FE17", "FE18", "FE19", "FE20", "FE21", "FE22", "FE24", "FE33", "FE34",
    ]);
  });

  it("FEs ligadas a um tipo de ensaio", () => {
    expect(unicos(ENSAIO_CATALOGO.flatMap((e) => e.fe_codes))).toEqual([
      "FE02", "FE07", "FE08", "FE17", "FE19", "FE20", "FE22", "FE33", "FE34",
    ]);
  });

  it("toda FE exportável e todo tipo de ensaio apontam para FE do catálogo", () => {
    const cat = new Set(Object.keys(FICHA_CATALOG));
    for (const c of FES_EXCEL_GENERICO) expect(cat.has(c), c).toBe(true);
    for (const c of ENSAIO_CATALOGO.flatMap((e) => e.fe_codes)) expect(cat.has(c), c).toBe(true);
  });
});
