import { describe, it, expect } from "vitest";
import ExcelJS from "exceljs";

import { buildOrigensDestinosXlsx, ORIGENS_DESTINOS_HEADERS } from "../export";
import type { OrigemDestinoExportRow } from "../queries";

/**
 * Export canônico origens-destinos-jazida.xlsx — valida o formato §13.1
 * das Instruções BD GPV: aba "Origens Destinos", 10 colunas na ordem exata
 * (é o contrato com o pipeline estrata.studio, não um layout interno).
 */

function makeRow(overrides: Partial<OrigemDestinoExportRow> = {}): OrigemDestinoExportRow {
  return {
    ID: "j-1",
    Nome: "J428B",
    Tipo: "JAZIDA",
    Municipio: "Alpercata",
    UF: "MG",
    "Km ref": "428",
    Latitude: "-19.008038",
    Longitude: "-41.987104",
    "Google Maps URL": "https://www.google.com/maps?q=-19.008038,-41.987104",
    Observacao: "Reforço do subleito; Volume aproveitável: 20165.519 m³; Confiança loc.: alta",
    ...overrides,
  };
}

describe("ORIGENS_DESTINOS_HEADERS", () => {
  it("tem as 10 colunas canônicas na ordem exata (§13.1)", () => {
    expect([...ORIGENS_DESTINOS_HEADERS]).toEqual([
      "ID",
      "Nome",
      "Tipo",
      "Municipio",
      "UF",
      "Km ref",
      "Latitude",
      "Longitude",
      "Google Maps URL",
      "Observacao",
    ]);
  });
});

describe("buildOrigensDestinosXlsx", () => {
  it("fase 2: o autor da planilha é o nome novo do produto", async () => {
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load((await buildOrigensDestinosXlsx([makeRow()])) as unknown as Parameters<typeof wb.xlsx.load>[0]);
    expect(wb.creator).toBe("PaviTrack.Studio");
  });

  it("gera xlsx com aba e colunas na ordem canônica", async () => {
    const buf = await buildOrigensDestinosXlsx([makeRow(), makeRow({ ID: "j-2", Nome: "J100", Tipo: "EMPRESTIMO" })]);
    expect(buf.length).toBeGreaterThan(0);

    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buf as unknown as Parameters<typeof wb.xlsx.load>[0]);
    const ws = wb.getWorksheet("Origens Destinos");
    expect(ws).toBeDefined();

    const header = ws!.getRow(1).values as unknown[];
    // values[0] é undefined (coluna 1-indexed)
    expect(header.slice(1)).toEqual([...ORIGENS_DESTINOS_HEADERS]);

    const row1 = ws!.getRow(2).values as unknown[];
    expect(row1[1]).toBe("j-1");
    expect(row1[2]).toBe("J428B");
    expect(row1[3]).toBe("JAZIDA");
    const row2 = ws!.getRow(3).values as unknown[];
    expect(row2[3]).toBe("EMPRESTIMO");
    expect(ws!.actualRowCount).toBe(3); // header + 2 linhas
  });
});
