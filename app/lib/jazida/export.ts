import "server-only";
import ExcelJS from "exceljs";
import { NOME_PRODUTO } from "@/lib/brand";
import type { OrigemDestinoExportRow } from "./queries";

/**
 * Export canônico `origens-destinos-jazida.xlsx` (Fase 5).
 *
 * Formato das Instruções BD GPV §13.1 — as mesmas 10 colunas, na mesma
 * ordem, na aba "Origens Destinos". É o mesmo formato que o pipeline
 * `BD GPV/tools/gerar_export_estrata.mjs` produz e que o estrata.studio
 * importa (`PUT /api/origens-destinos/bulk` / import.xlsx). PaviCycle é a
 * fonte operacional; o Estrata é quem analisa (viabilidade/DMT/custo).
 */

export const ORIGENS_DESTINOS_HEADERS = [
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
] as const;

export async function buildOrigensDestinosXlsx(
  rows: OrigemDestinoExportRow[]
): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = NOME_PRODUTO;
  const ws = wb.addWorksheet("Origens Destinos");

  ws.addRow([...ORIGENS_DESTINOS_HEADERS]);
  const header = ws.getRow(1);
  header.font = { bold: true };
  for (const row of rows) {
    ws.addRow(ORIGENS_DESTINOS_HEADERS.map((h) => row[h]));
  }

  // Larguras aproximadas das colunas de referência (Instruções §13.4)
  ws.columns = [
    { width: 38 }, // ID (uuid)
    { width: 16 },
    { width: 12 },
    { width: 32 },
    { width: 5 },
    { width: 10 },
    { width: 13 },
    { width: 13 },
    { width: 52 },
    { width: 60 },
  ];

  const buf = await wb.xlsx.writeBuffer();
  return Buffer.from(buf);
}
