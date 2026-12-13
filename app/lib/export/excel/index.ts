/**
 * Excel das fichas de ensaio.
 *
 * Toda ficha sai do mesmo gerador (`generico.ts`), montado a partir da spec do
 * catálogo em `lib/domain/ficha_catalogo/`: nenhuma planilha-modelo entra no arquivo.
 * `FES_EXCEL_GENERICO` lista as fichas com exportação; o botão da tela e a rota
 * de download consultam `EXPORTERS`.
 */

import type { FichaDetalheRow } from "@/lib/ficha/schema";
import { buildExcelGenerico, FES_EXCEL_GENERICO } from "./generico";

/**
 * Tipo do exporter: função pura (ficha) → Promise<Buffer>.
 */
export type ExcelExporter = (ficha: FichaDetalheRow) => Promise<Buffer>;

/**
 * Mapa fe_code → exporter function (curry sobre `buildExcel`).
 *
 * Uso típico:
 *   const exporter = EXPORTERS[ficha.fe_code];
 *   if (!exporter) throw new Error("FE não suportada");
 *   const buf = await exporter(ficha);
 */
export const EXPORTERS: Readonly<Record<string, ExcelExporter>> = Object.freeze(
  Object.fromEntries(
    FES_EXCEL_GENERICO.map((feCode) => [
      feCode,
      ((ficha: FichaDetalheRow) => buildExcel(feCode, ficha)) as ExcelExporter,
    ])
  )
);

/**
 * Gera o Buffer Excel da ficha a partir da spec do catálogo.
 *
 * Lança Error quando o `feCode` não tem spec no catálogo.
 */
export async function buildExcel(feCode: string, ficha: FichaDetalheRow): Promise<Buffer> {
  return buildExcelGenerico(feCode, ficha);
}
