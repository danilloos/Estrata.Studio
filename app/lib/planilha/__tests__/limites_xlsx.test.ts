import { describe, it, expect, vi } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import JSZip from "jszip";
import { gerarPlanilhaMalha } from "@/lib/malha/planilha_xlsx";
import {
  LIMITES_XLSX,
  areaDaReferencia,
  verificarLimitesXlsx,
} from "../limites_xlsx";
import { LINHA_1048576, MESCLAGEM_GIGANTE, SHEET1, alterarEntrada } from "./_xlsx_hostil";

// Os casos (e) e (e2) montam planilhas de vários megabytes para provar o teto: sozinhos levam ~1 s, mas com a
// suíte inteira em paralelo passam dos 5 s padrão. O limite maior vale só para este arquivo; as asserções não mudam.
vi.setConfig({ testTimeout: 30_000 });

const MODELO = readFileSync(path.join(process.cwd(), "public/modelos/modelo-sondagens.xlsx"));
const antesDeFechar = (extra: string) => (xml: string) => xml.replace("</worksheet>", `${extra}</worksheet>`);
const depoisDeDados = (extra: string) => (xml: string) => xml.replace("</sheetData>", `</sheetData>${extra}`);
const hostil = (alterar: (xml: string) => string) => alterarEntrada(MODELO, SHEET1, alterar);

describe("verificarLimitesXlsx — arquivos legítimos passam", () => {
  it("o modelo commitado de sondagens (8 abas, listas suspensas em 1000 linhas)", async () => {
    expect(await verificarLimitesXlsx(MODELO)).toBeNull();
  });

  it("a planilha da malha gerada pelo exportador real (a que o usuário baixa e reenvia)", async () => {
    const marcos = Array.from({ length: 300 }, (_, i) => ({
      rodovia: "BR-116/BA",
      uf: "BA",
      km: 100 + i / 10,
      rodovia_coincidente: null,
      km_coincidente: null,
      lon: -38.9,
      lat: -12.2,
      atributos: { zona: "Rural" },
      extras: { Observacao: `marco ${i}` },
    }));
    expect(await verificarLimitesXlsx(await gerarPlanilhaMalha(marcos))).toBeNull();
  });

  it("mesclagem pequena e coluna formatada até a 16384 (como o Excel grava) continuam aceitas", async () => {
    const bytes = await hostil((xml) =>
      depoisDeDados('<mergeCells count="1"><mergeCell ref="A1:D1"/></mergeCells>')(
        xml.replace("<cols>", '<cols><col min="60" max="16384" width="9" style="1"/>')
      )
    );
    expect(await verificarLimitesXlsx(bytes)).toBeNull();
  });
});

describe("verificarLimitesXlsx — arquivos hostis são recusados", () => {
  it("(a) mesclagem A1:XFD1048576 (38 KB que derruba o ExcelJS)", async () => {
    const bytes = await hostil(depoisDeDados(MESCLAGEM_GIGANTE));
    expect(bytes.length).toBeLessThan(100 * 1024);
    expect(await verificarLimitesXlsx(bytes)).toMatch(/mesclagem/i);
  });

  it("(a2) mesmo caso com aspas simples, espaços e número escrito como entidade", async () => {
    expect(await verificarLimitesXlsx(await hostil(depoisDeDados("<mergeCells><mergeCell  ref = 'A1:XFD1048576' /></mergeCells>")))).not.toBeNull();
    expect(await verificarLimitesXlsx(await hostil(depoisDeDados('<mergeCells><mergeCell ref="A1:XFD&#49;048576"/></mergeCells>')))).not.toBeNull();
  });

  it("(b) linha 1048576 e dimensão gigante", async () => {
    const linha = await hostil((xml) => xml.replace("</sheetData>", `${LINHA_1048576}</sheetData>`));
    expect(await verificarLimitesXlsx(linha)).toMatch(/linha/i);
    const dim = await hostil((xml) => xml.replace(/<dimension ref="[^"]*"\/>/, '<dimension ref="A1:XFD1048576"/>'));
    expect(await verificarLimitesXlsx(dim)).toMatch(/dimens/i);
  });

  it("(b2) coluna acima do teto em uma célula", async () => {
    const bytes = await hostil((xml) => xml.replace("</sheetData>", '<row r="3"><c r="ZZ3" t="inlineStr"><is><t>x</t></is></c></row></sheetData>'));
    expect(await verificarLimitesXlsx(bytes)).toMatch(/coluna/i);
  });

  it("(c) 10.000 mesclagens pequenas", async () => {
    const itens = Array.from({ length: 10_000 }, (_, i) => `<mergeCell ref="A${i + 2}:B${i + 2}"/>`).join("");
    const bytes = await hostil(depoisDeDados(`<mergeCells count="10000">${itens}</mergeCells>`));
    expect(await verificarLimitesXlsx(bytes)).toMatch(/mesclagens/i);
  });

  it("(c2) mesclagens que, somadas, passam da área total", async () => {
    const itens = Array.from({ length: 6 }, (_, i) => `<mergeCell ref="A${i * 1000 + 2}:AZ${i * 1000 + 1001}"/>`).join("");
    expect(await verificarLimitesXlsx(await hostil(depoisDeDados(`<mergeCells>${itens}</mergeCells>`)))).toMatch(/área/i);
  });

  it("(d) dataValidation com faixa gigante", async () => {
    const dv = '<dataValidations count="1"><dataValidation type="list" sqref="A1:XFD1048576"><formula1>"a,b"</formula1></dataValidation></dataValidations>';
    expect(await verificarLimitesXlsx(await hostil(depoisDeDados(dv)))).toMatch(/validação/i);
  });

  it("(d2) conditionalFormatting, autoFilter, hyperlink com faixa gigante", async () => {
    const cf = '<conditionalFormatting sqref="A1:A1048576"><cfRule type="expression" priority="1"><formula>1</formula></cfRule></conditionalFormatting>';
    expect(await verificarLimitesXlsx(await hostil(depoisDeDados(cf)))).toMatch(/formatação/i);
    expect(await verificarLimitesXlsx(await hostil(depoisDeDados('<autoFilter ref="A1:XFD1048576"/>')))).toMatch(/filtro/i);
    expect(await verificarLimitesXlsx(await hostil(depoisDeDados('<hyperlinks><hyperlink ref="A1:XFD1048576" r:id="rId1"/></hyperlinks>')))).toMatch(/hiperlink/i);
  });

  it("(d3) cols sobrepostos: soma das larguras passa do total do Excel", async () => {
    const cols = Array.from({ length: 10 }, () => '<col min="1" max="16384" width="9"/>').join("");
    const bytes = await hostil((xml) => xml.replace("<cols>", `<cols>${cols}`));
    expect(await verificarLimitesXlsx(bytes)).toMatch(/colunas/i);
    expect(await verificarLimitesXlsx(await hostil((xml) => xml.replace("<cols>", '<cols><col min="1" max="99999" width="9"/>')))).toMatch(/colunas/i);
  });

  it("(d4) definedName que cobre colunas inteiras", async () => {
    const bytes = await alterarEntrada(MODELO, "xl/workbook.xml", (xml) =>
      xml.includes("<definedNames>")
        ? xml.replace("<definedNames>", "<definedNames><definedName name=\"Tudo\">LOCA!$A:$XFD</definedName>")
        : xml.replace("</workbook>", '<definedNames><definedName name="Tudo">LOCA!$A:$XFD</definedName></definedNames></workbook>')
    );
    expect(await verificarLimitesXlsx(bytes)).toMatch(/nome definido/i);
  });

  it("(d5) tabela com faixa gigante em xl/tables", async () => {
    const zip = await JSZip.loadAsync(MODELO);
    zip.file("xl/tables/table1.xml", '<table id="1" name="T" ref="A1:XFD1048576"/>');
    const bytes = await zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" });
    expect(await verificarLimitesXlsx(bytes)).toMatch(/tabela/i);
  });

  it("(d6) planilha sob qualquer nome de caminho também é inspecionada", async () => {
    const zip = await JSZip.loadAsync(MODELO);
    const xml = await zip.file(SHEET1)!.async("string");
    zip.file("xl/escondida/qualquer.xml", xml.replace("</sheetData>", `</sheetData>${MESCLAGEM_GIGANTE}`));
    const bytes = await zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" });
    expect(await verificarLimitesXlsx(bytes)).toMatch(/mesclagem/i);
  });

  it("(e) XML de uma planilha acima do teto de tamanho", async () => {
    const enchimento = `<!--${"x".repeat(LIMITES_XLSX.MAX_BYTES_XML + 1024)}-->`;
    const bytes = await hostil(antesDeFechar(enchimento));
    expect(bytes.length).toBeLessThan(200 * 1024); // comprime muito: o teto vale para o descompactado
    expect(await verificarLimitesXlsx(bytes)).toMatch(/tamanho/i);
  });

  it("(e2) sharedStrings acima do teto, planilhas demais, células e linhas demais", async () => {
    const ss = await alterarEntrada(MODELO, "xl/sharedStrings.xml", (xml) =>
      xml.replace("</sst>", `<!--${"x".repeat(LIMITES_XLSX.MAX_BYTES_XML + 1024)}--></sst>`)
    );
    expect(await verificarLimitesXlsx(ss)).toMatch(/tamanho/i);

    const abas = Array.from({ length: LIMITES_XLSX.MAX_PLANILHAS + 1 }, (_, i) => `<sheet name="S${i}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join("");
    const muitasAbas = await alterarEntrada(MODELO, "xl/workbook.xml", (xml) => xml.replace(/<sheets>.*<\/sheets>/s, `<sheets>${abas}</sheets>`));
    expect(await verificarLimitesXlsx(muitasAbas)).toMatch(/planilhas/i);

    const celulas = Array.from({ length: LIMITES_XLSX.MAX_CELULAS + 1 }, () => '<c r="A1"/>').join("");
    expect(await verificarLimitesXlsx(await hostil((xml) => xml.replace("</sheetData>", `${celulas}</sheetData>`)))).toMatch(/células/i);
  });

  it("(f) entrada UTF-16 (o regex não leria o XML) é recusada", async () => {
    const zip = await JSZip.loadAsync(MODELO);
    zip.file(SHEET1, Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from("<worksheet/>", "utf16le")]));
    const bytes = await zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" });
    expect(await verificarLimitesXlsx(bytes)).toMatch(/codificação/i);
  });

  it("zip ilegível → recusa em vez de lançar", async () => {
    expect(await verificarLimitesXlsx(Buffer.from("PK\u0003\u0004lixo"))).not.toBeNull();
  });
});

describe("areaDaReferencia", () => {
  it("mede célula, faixa, linha inteira e coluna inteira; recusa o que não é referência", () => {
    expect(areaDaReferencia("B2")).toMatchObject({ area: 1, linhaMax: 2, colunaMax: 2 });
    expect(areaDaReferencia("$A$1:$C$4")).toMatchObject({ area: 12, linhaMax: 4, colunaMax: 3 });
    expect(areaDaReferencia("D4:A1")).toMatchObject({ area: 16 });
    expect(areaDaReferencia("A:A")).toMatchObject({ area: 1_048_576 });
    expect(areaDaReferencia("3:3")).toMatchObject({ area: 16_384 });
    expect(areaDaReferencia("A1:XFD1048576")!.area).toBe(16_384 * 1_048_576);
    for (const ruim of ["", "A1:B2:C3", "XFE1", "A0", "A1048577", "1A", "A&#49;", "ABCD1"]) {
      expect(areaDaReferencia(ruim)).toBeNull();
    }
  });
});
