import { describe, expect, it } from "vitest";
import JSZip from "jszip";
import { lerXml, numeroParaColuna, colunaParaNumero, retratoTexto, retratoXlsx, serializarRetrato } from "./_retrato_xlsx";

/** xlsx montado à mão, com XML conhecido, para provar o extrator sem nenhuma biblioteca de planilha. */
const CABECALHO = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const NS = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';

async function montar(parts: Record<string, string>): Promise<Buffer> {
  const zip = new JSZip();
  for (const [nome, xml] of Object.entries(parts)) zip.file(nome, `${CABECALHO}${xml}`);
  return zip.generateAsync({ type: "nodebuffer" });
}

const WORKBOOK = `<workbook ${NS}><sheets><sheet name="Dados &amp; Mais" sheetId="7" r:id="rId9"/><sheet name="Oculta" sheetId="8" state="hidden" r:id="rId3"/></sheets><definedNames><definedName name="_xlnm._FilterDatabase" localSheetId="0" hidden="1">'Dados &amp; Mais'!$A$2:$C$9</definedName></definedNames></workbook>`;
const RELS = `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId9" Type="x" Target="worksheets/a.xml"/><Relationship Id="rId3" Type="x" Target="/xl/worksheets/b.xml"/></Relationships>`;
const STRINGS = `<sst ${NS}><si><t>Título</t></si><si><r><rPr><b/></rPr><t>Rico </t></r><r><t>texto</t></r></si><si><t xml:space="preserve"> com espaço </t><rPh sb="0" eb="1"><t>FONETICA</t></rPh></si></sst>`;
const STYLES = `<styleSheet ${NS}>
<numFmts count="1"><numFmt numFmtId="164" formatCode="0.000"/></numFmts>
<fonts count="4"><font><sz val="11"/><color theme="1"/><name val="Calibri"/></font><font><b/><sz val="13"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font><font><i/><u/><sz val="11"/><color theme="1"/><name val="Arial"/></font><font><b/><sz val="11"/><color theme="1"/><name val="Calibri"/></font></fonts>
<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF1F3A5F"/></patternFill></fill></fills>
<borders count="2"><border><left/><right/><top/><bottom/></border><border><left style="thin"/><right/><top style="thin"/><bottom/></border></borders>
<cellXfs count="7">
<xf numFmtId="0" fontId="0" fillId="0" borderId="0"/>
<xf numFmtId="0" fontId="1" fillId="2" borderId="0"/>
<xf numFmtId="164" fontId="0" fillId="0" borderId="0"/>
<xf numFmtId="14" fontId="0" fillId="0" borderId="0"/>
<xf numFmtId="0" fontId="3" fillId="0" borderId="1"><alignment horizontal="center" vertical="top" wrapText="1"/></xf>
<xf numFmtId="0" fontId="2" fillId="0" borderId="0"/>
<xf numFmtId="49" fontId="0" fillId="0" borderId="0"/>
</cellXfs></styleSheet>`;

const ABA_A = `<worksheet ${NS}>
<sheetPr/><sheetFormatPr defaultRowHeight="15"/>
<sheetViews><sheetView workbookViewId="0" showGridLines="0"><pane state="frozen" ySplit="2" xSplit="1" topLeftCell="B3"/></sheetView></sheetViews>
<cols><col min="1" max="1" width="38" customWidth="1"/><col min="2" max="3" width="12.5" customWidth="1"/><col min="4" max="4" width="9" style="4"/></cols>
<sheetData>
<row r="1" s="1" customFormat="1" ht="30" customHeight="1"><c r="A1" s="1" t="s"><v>0</v></c><c r="B1" s="1"/><c r="C1" s="1"/></row>
<row r="2"><c r="A2" t="s"><v>1</v></c><c r="B2" s="2"><v>1.5</v></c><c r="C2" s="3"><v>46000</v></c><c r="D2" s="4" t="b"><v>1</v></c></row>
<row r="3"><c r="A3" t="inlineStr"><is><t>em linha</t></is></c><c r="B3"><f>B2*2</f><v>3</v></c><c r="C3" t="str"><f>"x"&amp;"y"</f><v>xy</v></c><c r="D3" t="e"><v>#DIV/0!</v></c></row>
<row r="4" hidden="1"><c r="A4" t="s" s="5"><v>2</v></c><c r="B4" s="6" t="str"><v>007</v></c></row>
</sheetData>
<autoFilter ref="A2:C9"/>
<mergeCells count="2"><mergeCell ref="A1:C1"/><mergeCell ref="A5:B6"/></mergeCells>
<dataValidations count="4">
<dataValidation type="list" allowBlank="1" sqref="E2"><formula1>"Sim,Não"</formula1></dataValidation>
<dataValidation type="list" allowBlank="1" sqref="E3"><formula1>"Sim,Não"</formula1></dataValidation>
<dataValidation type="list" allowBlank="1" sqref="E4:E5 E7"><formula1>"Sim,Não"</formula1></dataValidation>
<dataValidation type="whole" operator="between" showErrorMessage="1" errorTitle="Erro" error="Entre 1 e 9" sqref="F2:F3"><formula1>1</formula1><formula2>9</formula2></dataValidation>
</dataValidations>
</worksheet>`;
const ABA_B = `<worksheet ${NS}><sheetData><row r="1"><c r="A1"><v>9</v></c></row></sheetData></worksheet>`;
const CORE = `<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/"><dc:creator>Autor Teste</dc:creator><cp:lastModifiedBy>Outro</cp:lastModifiedBy><dcterms:created>2030-01-01T00:00:00Z</dcterms:created></cp:coreProperties>`;

const PARTES = {
  "xl/workbook.xml": WORKBOOK,
  "xl/_rels/workbook.xml.rels": RELS,
  "xl/sharedStrings.xml": STRINGS,
  "xl/styles.xml": STYLES,
  "xl/worksheets/a.xml": ABA_A,
  "xl/worksheets/b.xml": ABA_B,
  "docProps/core.xml": CORE,
};

describe("retratoXlsx (extrator neutro)", () => {
  it("lê abas na ordem, com nome decodificado, estado e nome definido por aba", async () => {
    const r = await retratoXlsx(await montar(PARTES));
    expect(r.abas.map((a) => [a.nome, a.estado])).toEqual([["Dados & Mais", undefined], ["Oculta", "hidden"]]);
    expect(r.nomesDefinidos).toEqual([{ nome: "_xlnm._FilterDatabase", aba: "Dados & Mais", valor: "'Dados & Mais'!$A$2:$C$9" }]);
    expect(r.propriedades).toEqual({ criador: "Autor Teste", ultimoModificadoPor: "Outro", temDataCriacao: true });
    expect(r.fontePadrao).toEqual({ nome: "Calibri", tamanho: 11 });
  });

  it("células: tipo, valor (sharedStrings, rich text, inline, fórmula, booleano, erro) e estilo resolvido", async () => {
    const [a] = (await retratoXlsx(await montar(PARTES))).abas;
    const por = Object.fromEntries(a.celulas.map((c) => [c.end, c]));
    expect(por.A1).toEqual({ end: "A1", tipo: "texto", valor: "Título", estilo: { negrito: true, tamanho: 13, corFonte: "#FFFFFF", preenchimento: "#1F3A5F" } });
    expect(por.B1).toEqual({ end: "B1", tipo: "vazia", estilo: { negrito: true, tamanho: 13, corFonte: "#FFFFFF", preenchimento: "#1F3A5F" } });
    expect(por.A2).toEqual({ end: "A2", tipo: "texto", valor: "Rico texto" });
    expect(por.B2).toEqual({ end: "B2", tipo: "numero", valor: 1.5, estilo: { formato: "0.000" } });
    expect(por.C2).toEqual({ end: "C2", tipo: "data", valor: 46000, estilo: { formato: "mm-dd-yy" } });
    expect(por.D2).toEqual({
      end: "D2", tipo: "booleano", valor: true,
      estilo: { negrito: true, alinhamentoH: "center", alinhamentoV: "top", quebraTexto: true, bordas: "TE" },
    });
    expect(por.A3).toEqual({ end: "A3", tipo: "texto", valor: "em linha" });
    expect(por.B3).toEqual({ end: "B3", tipo: "formula", formula: "B2*2", valor: 3 });
    expect(por.C3).toEqual({ end: "C3", tipo: "formula", formula: '"x"&"y"', valor: "xy" });
    expect(por.D3).toEqual({ end: "D3", tipo: "erro", valor: "#DIV/0!" });
    expect(por.A4).toEqual({ end: "A4", tipo: "texto", valor: " com espaço ", estilo: { italico: true, sublinhado: true, fonte: "Arial" } });
    expect(por.B4).toEqual({ end: "B4", tipo: "texto", valor: "007", estilo: { formato: "@" } });
  });

  it("colunas, linhas, mesclagens, painel congelado, filtro e grade", async () => {
    const [a] = (await retratoXlsx(await montar(PARTES))).abas;
    expect(a.colunas).toEqual([
      { de: "A", ate: "A", largura: 38 },
      { de: "B", ate: "C", largura: 12.5 },
      { de: "D", ate: "D", largura: 9, estilo: { negrito: true, alinhamentoH: "center", alinhamentoV: "top", quebraTexto: true, bordas: "TE" } },
    ]);
    expect(a.linhas).toEqual([
      { n: 1, altura: 30, estilo: { negrito: true, tamanho: 13, corFonte: "#FFFFFF", preenchimento: "#1F3A5F" } },
      { n: 4, oculta: true },
    ]);
    expect(a.mesclagens).toEqual(["A1:C1", "A5:B6"]);
    expect(a.congelado).toEqual({ linhas: 2, colunas: 1 });
    expect(a.filtro).toBe("A2:C9");
    expect(a.gradeVisivel).toBe(false);
    expect(a.padrao).toEqual({ alturaLinha: 15 });
  });

  it("validações de dados: agrupa por assinatura e compacta em faixas; lista vira array", async () => {
    const [a] = (await retratoXlsx(await montar(PARTES))).abas;
    expect(a.validacoes).toEqual([
      { tipo: "list", lista: ["Sim", "Não"], permitirVazio: true, mostrarErro: false, faixas: ["E2:E5", "E7"] },
      {
        tipo: "whole", operador: "between", formula1: "1", formula2: "9", permitirVazio: false, mostrarErro: true,
        tituloErro: "Erro", mensagemErro: "Entre 1 e 9", faixas: ["F2:F3"],
      },
    ]);
  });

  it("é estável: mesmo arquivo, mesmo texto; data de criação não entra; ordem dos elementos não importa", async () => {
    const um = await retratoTexto(await montar(PARTES));
    const outro = await retratoTexto(await montar({ ...PARTES, "docProps/core.xml": CORE.replace("2030-01-01", "2031-02-02") }));
    expect(outro).toBe(um);
    expect(um.endsWith("}\n")).toBe(true);
    expect(um).not.toContain("2030");
  });

  it("aba sem estilo, sem fórmula e sem recursos devolve só o que existe", async () => {
    const r = await retratoXlsx(await montar(PARTES));
    expect(r.abas[1]).toMatchObject({ nome: "Oculta", celulas: [{ end: "A1", tipo: "numero", valor: 9 }], congelado: null, filtro: null, validacoes: [], mesclagens: [] });
  });

  it("recusa xlsx sem workbook e aba sem planilha", async () => {
    await expect(retratoXlsx(await montar({ "xl/styles.xml": STYLES }))).rejects.toThrow(/workbook/);
    await expect(retratoXlsx(await montar({ ...PARTES, "xl/worksheets/b.xml": "" }).then((b) => JSZipSemEntrada(b, "xl/worksheets/b.xml")))).rejects.toThrow(/sem planilha/);
  });
});

async function JSZipSemEntrada(bytes: Buffer, nome: string): Promise<Buffer> {
  const zip = await JSZip.loadAsync(bytes);
  zip.remove(nome);
  return zip.generateAsync({ type: "nodebuffer" });
}

describe("auxiliares do extrator", () => {
  it("lerXml: prefixos, entidades, CDATA, comentário e aspas com '>'", () => {
    const n = lerXml('<?xml version="1.0"?><x:a href=\'1>2\' q="a&amp;b"><!-- c --><b>&#65;&#x42;&lt;<![CDATA[<z>]]></b><c/></x:a>');
    expect(n.nome).toBe("a");
    expect(n.attrs).toEqual({ href: "1>2", q: "a&b" });
    expect(n.filhos.map((f) => f.nome)).toEqual(["b", "c"]);
    expect(n.filhos[0].texto).toBe("AB<<z>");
  });

  it("letras de coluna", () => {
    expect([1, 26, 27, 52, 703, 16384].map(numeroParaColuna)).toEqual(["A", "Z", "AA", "AZ", "AAA", "XFD"]);
    expect(["A", "Z", "AA", "XFD"].map(colunaParaNumero)).toEqual([1, 26, 27, 16384]);
  });

  it("serializarRetrato: objeto curto fica em uma linha; célula longa quebra; é JSON válido", () => {
    const v = { a: 1, lista: [{ end: "A1", tipo: "texto", valor: "x" }], longo: Array.from({ length: 30 }, (_, i) => ({ end: `A${i}`, tipo: "numero", valor: i })) };
    const s = serializarRetrato(v);
    expect(JSON.parse(s)).toEqual(v);
    expect(s).toContain('{"end":"A1","tipo":"texto","valor":"x"}');
    expect(s.split("\n").length).toBeGreaterThan(30);
  });
});
