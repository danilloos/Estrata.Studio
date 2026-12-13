import JSZip from "jszip";

/**
 * Monta .xlsx hostis EM MEMÓRIA (nunca em disco): pega um xlsx válido e troca o XML de uma entrada.
 * Cada caso muda uma linha do XML, como no relatório de pesquisa da troca de biblioteca.
 */
export async function alterarEntrada(
  base: Uint8Array,
  caminho: string,
  alterar: (xml: string) => string
): Promise<Buffer> {
  const zip = await JSZip.loadAsync(base);
  const entrada = zip.file(caminho);
  if (!entrada) throw new Error(`entrada ${caminho} não existe no xlsx base`);
  zip.file(caminho, alterar(await entrada.async("string")));
  return zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" });
}

/** Insere XML logo antes de `</sheetData>` (linhas) ou depois dele (mesclagens etc.). */
export const depoisDeSheetData = (xml: string) => (extra: string) => xml.replace("</sheetData>", `</sheetData>${extra}`);
export const dentroDeSheetData = (xml: string) => (extra: string) => xml.replace("</sheetData>", `${extra}</sheetData>`);

export const SHEET1 = "xl/worksheets/sheet1.xml";

export const MESCLAGEM_GIGANTE = '<mergeCells count="1"><mergeCell ref="A1:XFD1048576"/></mergeCells>';
export const LINHA_1048576 = '<row r="1048576"><c r="A1048576" t="inlineStr"><is><t>x</t></is></c></row>';
