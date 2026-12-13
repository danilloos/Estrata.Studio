/**
 * Helpers de I/O do export Excel.
 */

import type ExcelJS from "exceljs";

/**
 * Converte workbook para Buffer (Node).
 */
export async function writeWorkbookToBuffer(wb: ExcelJS.Workbook): Promise<Buffer> {
  const u8 = await wb.xlsx.writeBuffer();
  return Buffer.isBuffer(u8) ? u8 : Buffer.from(u8);
}
