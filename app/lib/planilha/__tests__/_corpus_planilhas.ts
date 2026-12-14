import ExcelJS from "exceljs";
import JSZip from "jszip";
import { readFileSync } from "node:fs";
import path from "node:path";
import { gerarPlanilhaMalha } from "@/lib/malha/planilha_xlsx";

/**
 * Corpus de planilhas para os testes de paridade dos leitores. Cada caso monta, em memória, uma aba
 * `LOCA` (a sondagem exige esse nome; a malha cai na primeira aba quando não acha `Malha`) com o
 * cabeçalho na linha 1, mais casos que variam o arquivo todo (abas, calendário 1904...).
 * Os arquivos são gravados pelo exceljs (a GERAÇÃO continua com ele) e, quando preciso, ajustados no XML.
 */

export const CABECALHO = ["Codigo (COD)", "Valor (VAL)", "Data (DAT)", "Obs (OBS)"];

export interface CasoCorpus {
  nome: string;
  montar: () => Promise<Buffer>;
}

type Montador = (ws: ExcelJS.Worksheet, wb: ExcelJS.Workbook) => void;

async function gravar(wb: ExcelJS.Workbook): Promise<Buffer> {
  return Buffer.from(await wb.xlsx.writeBuffer());
}

/** Uma aba LOCA com o cabeçalho padrão na linha 1; o montador acrescenta o resto. */
function aba(montador: Montador, opcoes: { date1904?: boolean } = {}): () => Promise<Buffer> {
  return async () => {
    const wb = new ExcelJS.Workbook();
    if (opcoes.date1904) wb.properties.date1904 = true;
    const ws = wb.addWorksheet("LOCA");
    ws.addRow(CABECALHO);
    montador(ws, wb);
    return gravar(wb);
  };
}

const D = (ano: number, mes: number, dia: number, h = 0, mi = 0, s = 0, ms = 0) =>
  new Date(Date.UTC(ano, mes - 1, dia, h, mi, s, ms));

function comHora(ws: ExcelJS.Worksheet, linha: number, serial: number, formato = "hh:mm") {
  const c = ws.getCell(linha, 2);
  c.value = serial;
  c.numFmt = formato;
}

async function remendar(base: Buffer, caminho: string, alterar: (xml: string) => string): Promise<Buffer> {
  const zip = await JSZip.loadAsync(base);
  const entrada = zip.file(caminho);
  if (!entrada) throw new Error(`entrada ${caminho} não existe`);
  zip.file(caminho, alterar(await entrada.async("string")));
  return zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" });
}

export const CASOS: CasoCorpus[] = [
  {
    nome: "modelo real de sondagens (public/modelos/modelo-sondagens.xlsx)",
    montar: async () => readFileSync(path.join(process.cwd(), "public/modelos/modelo-sondagens.xlsx")),
  },
  {
    nome: "planilha da malha gerada pelo exportador real (3 marcos, atributos e extras)",
    montar: () =>
      gerarPlanilhaMalha(
        Array.from({ length: 3 }, (_, i) => ({
          rodovia: "BR-000/XX",
          uf: "XX",
          km: 10 + i / 10,
          rodovia_coincidente: i === 1 ? "BR-999/XX" : null,
          km_coincidente: i === 1 ? 5.25 : null,
          lon: -40 + i / 1000,
          lat: -10 + i / 1000,
          atributos: { zona: i === 0 ? "Rural" : "Urbana", acostamento_atual: i % 2 === 0 },
          extras: { "Observação extra": `marco ${i}` },
        }))
      ),
  },
  {
    nome: "números (inteiro, decimal, negativo, grande, zero)",
    montar: aba((ws) => {
      ws.addRow(["a", 1, 0.1 + 0.2, "x"]);
      ws.addRow(["b", -5, 1e21, ""]);
      ws.addRow(["c", 12345678901234, 3.14159265358979, "y"]);
      ws.addRow(["d", 0, -0.5, "z"]);
      ws.addRow(["e", 485284.0024, 90791327888, "w"]);
    }),
  },
  {
    nome: "texto que parece número (zero à esquerda, vírgula, espaços, tabulação, quebra de linha)",
    montar: aba((ws) => {
      ws.addRow(["001", "00123456789", "1,5", "10.5"]);
      ws.addRow([" 7 ", "", "   ", "tab\tinterno"]);
      ws.addRow(["a\nb", "  borda  ", "=1+1", "'apostrofo"]);
      ws.addRow(["12345678901", "1e3", "0x10", "+55 (11) 9999-0000"]);
      ws.addRow(["ação, não & <b> é \"x\"", "日本語", "😀", "Ç"]);
    }),
  },
  {
    nome: "booleanos",
    montar: aba((ws) => {
      ws.addRow(["a", true, false, "x"]);
      ws.addRow([true, "b", false, null]);
    }),
  },
  {
    nome: "células vazias e linhas em branco no meio",
    montar: aba((ws) => {
      ws.addRow(["a", null, "c", null]);
      ws.addRow([]);
      ws.addRow([null, null, null, null]);
      ws.addRow(["", "", "", ""]);
      ws.addRow(["   ", " ", "", "fim"]);
      ws.getCell(10, 3).value = "linha 10";
      ws.getCell(12, 1).value = "linha 12";
    }),
  },
  {
    nome: "células só com estilo (sem valor) e linha só com estilo",
    montar: aba((ws) => {
      ws.addRow(["a", 1, null, null]);
      ws.getCell(3, 2).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFFF0000" } };
      ws.getCell(4, 5).font = { bold: true };
      ws.addRow(["b", 2, null, null]);
    }),
  },
  {
    nome: "datas (dia, data e hora, 1900, 1950, 1970, 2100, fim do dia)",
    montar: aba((ws) => {
      ws.addRow(["a", D(2026, 2, 3), D(2026, 2, 3, 13, 45, 30), "x"]);
      ws.addRow(["b", D(2026, 12, 31, 23, 59, 59), D(1970, 1, 1), "x"]);
      ws.addRow(["c", D(1950, 6, 15), D(2100, 3, 1), "x"]);
      ws.addRow(["d", D(1900, 3, 1), D(1900, 1, 15), "x"]);
      ws.addRow(["e", D(2026, 2, 3, 0, 0, 0, 1), D(2026, 2, 3, 23, 59, 59, 999), "x"]);
      ws.addRow(["f", D(2024, 2, 29), D(2025, 12, 31, 12), "x"]);
    }),
  },
  {
    nome: "datas no calendário 1904",
    montar: aba(
      (ws) => {
        ws.addRow(["a", D(2026, 2, 3), D(2026, 2, 3, 13, 45), "x"]);
        ws.addRow(["b", D(1999, 12, 31, 23, 59, 59), D(1904, 1, 2), "x"]);
      },
      { date1904: true }
    ),
  },
  {
    nome: "horas puras de todos os minutos do dia",
    montar: aba((ws) => {
      for (let m = 0; m < 1440; m++) {
        const r = ws.addRow(["h", null, null, null]);
        comHora(ws, r.number, m / 1440);
      }
    }),
  },
  {
    nome: "horas com ruído de ponto flutuante (como o Excel grava)",
    montar: aba((ws) => {
      const seriais = [0.3541666666678793, 0.5, 0.999988425925926, 0.0000115740740740741, 1 / 3, 2 / 3, 0.7083333333321207, 0.25 + 1e-13, 0.25 - 1e-13];
      for (const s of seriais) comHora(ws, ws.addRow(["h"]).number, s);
    }),
  },
  {
    nome: "horas puras a cada 59 segundos (formato hh:mm:ss)",
    montar: aba((ws) => {
      for (let s = 0; s < 86400; s += 59) comHora(ws, ws.addRow(["h"]).number, s / 86400, "hh:mm:ss");
    }),
  },
  {
    nome: "data e hora com ruído (serial inteiro mais fração)",
    montar: aba((ws) => {
      const base = 46056; // 2026-02-03
      const fracoes = [0, 0.5, 0.9999999999, 0.99999999, 0.123456789, 1 - 1e-11, 1 - 1e-9, 1e-11, 0.4999999999];
      for (const f of fracoes) {
        const r = ws.addRow(["d"]);
        const c = ws.getCell(r.number, 3);
        c.value = base + f;
        c.numFmt = "yyyy-mm-dd hh:mm:ss";
      }
    }),
  },
  {
    nome: "formatos de número que são (ou não) data",
    montar: aba((ws) => {
      const formatos = ["dd/mm/yyyy", "mm-dd-yy", "h:mm", "h:mm:ss", "0.00", "0%", "@", "General", "[h]:mm:ss", "[$-F800]dddd, mmmm dd, yyyy", "yyyy", "mmm", "0.00E+00", "#,##0", '"R$" #,##0.00', "d", "s", "hh:mm AM/PM", "yyyy-mm-dd;@"];
      for (const f of formatos) {
        const r = ws.addRow(["f"]);
        const c = ws.getCell(r.number, 2);
        c.value = 46056.5;
        c.numFmt = f;
        const c2 = ws.getCell(r.number, 3);
        c2.value = 0.25;
        c2.numFmt = f;
      }
    }),
  },
  {
    nome: "formato embutido de data (ids 14 a 22 e 45 a 47) e ids que o exceljs não conhece",
    montar: async () => {
      const base = await aba((ws) => {
        const ids = ["dd/mm/yyyy", "d-mmm-yy", "d-mmm", "mmm-yy", "h:mm AM/PM", "h:mm:ss AM/PM", "h:mm", "h:mm:ss", "m/d/yy h:mm", "mm:ss", "[h]:mm:ss", "mmss.0"];
        ids.forEach((f, i) => {
          const c = ws.getCell(i + 2, 2);
          c.value = 46056.5 + i / 7;
          c.numFmt = f;
        });
      })();
      // Troca os formatos personalizados (ids 164...) por ids embutidos: 14 a 22, 45 a 47 e depois 27 a 31 (locale).
      const ids = [14, 15, 16, 17, 18, 19, 20, 21, 22, 45, 46, 47];
      return remendar(base, "xl/styles.xml", (xml) => {
        let i = 0;
        return xml.replace(/<numFmts[^>]*>.*?<\/numFmts>/, "").replace(/numFmtId="(\d+)"/g, (m, id) => (Number(id) >= 164 ? `numFmtId="${ids[Math.min(i++, ids.length - 1)] ?? 14}"` : m));
      });
    },
  },
  {
    nome: "ids de formato de data de outros idiomas (27 a 36 e 50 a 58)",
    montar: async () => {
      const base = await aba((ws) => {
        for (let i = 0; i < 12; i++) {
          const c = ws.getCell(i + 2, 2);
          c.value = 46056.5 + i / 7;
          c.numFmt = `dd/mm/yyyy"${"x".repeat(i + 1)}"`;
        }
      })();
      const ids = [27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 50, 58];
      return remendar(base, "xl/styles.xml", (xml) => {
        let i = 0;
        return xml.replace(/<numFmts[^>]*>.*?<\/numFmts>/, "").replace(/numFmtId="(\d+)"/g, (m, id) => (Number(id) >= 164 ? `numFmtId="${ids[Math.min(i++, ids.length - 1)]}"` : m));
      });
    },
  },
  {
    nome: "fórmulas com valor em cache (número, texto, booleano, data, erro) e uma sem valor no meio da linha",
    montar: aba((ws) => {
      ws.addRow(["a", { formula: "1+1", result: 2 }, { formula: 'A2&"x"', result: "ax" }, { formula: "TRUE()", result: true }]);
      ws.addRow(["b", { formula: "NOW()", result: D(2026, 2, 3) }, { formula: "A1" } as ExcelJS.CellValue, { formula: "1/0", result: { error: "#DIV/0!" } }]);
      ws.addRow(["c", { formula: "A1", result: 7.5 }, { formula: "B1", result: "texto" }, { formula: "C1", result: " espaço " }]);
    }),
  },
  {
    nome: "erros de célula",
    montar: aba((ws) => {
      ws.addRow(["a", { error: "#N/A" }, { error: "#DIV/0!" }, { error: "#REF!" }]);
      ws.addRow(["b", { error: "#VALUE!" }, { error: "#NAME?" }, "ok"]);
      ws.addRow([{ error: "#N/A" }]);
    }),
  },
  {
    nome: "células mescladas (vertical, horizontal, bloco, mestre vazio)",
    montar: aba((ws) => {
      ws.addRow(["m1", "v", "x", "y"]);
      ws.addRow(["m2", null, null, null]);
      ws.addRow(["m3", null, "p", "q"]);
      ws.addRow(["", null, null, null]);
      ws.addRow(["z", "w", null, null]);
      ws.mergeCells("A2:A4");
      ws.mergeCells("B2:B3");
      ws.mergeCells("C5:D5");
      ws.mergeCells("A7:C9");
      ws.getCell("A7").value = "bloco";
    }),
  },
  {
    nome: "mesclagem que cria linhas inexistentes",
    montar: aba((ws) => {
      ws.addRow(["a", 1, 2, 3]);
      ws.getCell("A20").value = "topo";
      ws.mergeCells("A20:B24");
    }),
  },
  {
    nome: "mesclagens sobrepostas (arquivo inválido)",
    montar: async () => {
      const base = await aba((ws) => {
        ws.addRow(["a", 1, 2, 3]);
        ws.addRow(["b", 1, 2, 3]);
        ws.addRow(["c", 1, 2, 3]);
        ws.mergeCells("A2:B3");
      })();
      return remendar(base, "xl/worksheets/sheet1.xml", (xml) =>
        xml.replace('<mergeCells count="1"><mergeCell ref="A2:B3"/></mergeCells>', '<mergeCells count="2"><mergeCell ref="A2:B3"/><mergeCell ref="B3:C4"/></mergeCells>')
      );
    },
  },
  {
    nome: "hiperlinks e texto com formatação rica",
    montar: aba((ws) => {
      ws.addRow([
        { text: "site", hyperlink: "https://exemplo.com.br" } as ExcelJS.CellValue,
        { richText: [{ text: "SP-" }, { text: "01", font: { bold: true } }, { text: " " }] } as ExcelJS.CellValue,
        { richText: [{ text: "  a" }, { text: "b  " }] } as ExcelJS.CellValue,
        { text: "mailto", hyperlink: "mailto:a@b.com" } as ExcelJS.CellValue,
      ]);
      ws.addRow([{ text: 123 as unknown as string, hyperlink: "https://x.y" } as ExcelJS.CellValue]);
    }),
  },
  {
    nome: "linhas e colunas ocultas",
    montar: aba((ws) => {
      ws.addRow(["a", 1, 2, 3]);
      ws.addRow(["b", 4, 5, 6]);
      ws.addRow(["c", 7, 8, 9]);
      ws.getRow(3).hidden = true;
      ws.getColumn(2).hidden = true;
    }),
  },
  {
    nome: "painel congelado, filtro, validação e largura (não mudam os valores)",
    montar: aba((ws) => {
      ws.views = [{ state: "frozen", ySplit: 1 }];
      ws.autoFilter = "A1:D1";
      ws.getColumn(1).width = 30;
      (ws as unknown as { dataValidations: { add: (r: string, v: object) => void } }).dataValidations.add("A2:A10", {
        type: "list",
        allowBlank: true,
        formulae: ['"x,y,z"'],
      });
      ws.addRow(["x", 1, 2, 3]);
      ws.addRow(["y", 4, 5, 6]);
    }),
  },
  {
    nome: "cabeçalho deslocado (linhas de título acima)",
    montar: async () => {
      const wb = new ExcelJS.Workbook();
      const ws = wb.addWorksheet("LOCA");
      ws.addRow(["Título do relatório"]);
      ws.addRow([]);
      ws.addRow(CABECALHO);
      ws.addRow(["a", 1, 2, 3]);
      ws.addRow(["b", 4, 5, 6]);
      return gravar(wb);
    },
  },
  {
    nome: "cabeçalho com duas linhas candidatas (a de mais rótulos vence)",
    montar: async () => {
      const wb = new ExcelJS.Workbook();
      const ws = wb.addWorksheet("LOCA");
      ws.addRow(["Grupo (G)", "Outro (O)"]);
      ws.addRow(CABECALHO);
      ws.addRow(["a", 1, 2, 3]);
      return gravar(wb);
    },
  },
  {
    nome: "cabeçalho com lacuna, coluna extra e rótulo repetido",
    montar: async () => {
      const wb = new ExcelJS.Workbook();
      const ws = wb.addWorksheet("LOCA");
      ws.addRow(["Codigo (COD)", null, "Data (DAT)", "Codigo (COD)", "Sem codigo"]);
      ws.addRow(["a", "b", "c", "d", "e", "f"]);
      return gravar(wb);
    },
  },
  {
    nome: "abas: nome com acento, caixa mista, ordem, aba oculta e abas extras",
    montar: async () => {
      const wb = new ExcelJS.Workbook();
      wb.addWorksheet("Capa").addRow(["nada"]);
      const loca = wb.addWorksheet(" loca ");
      loca.addRow(CABECALHO);
      loca.addRow(["a", 1, 2, 3]);
      const ocu = wb.addWorksheet("GEOL", { state: "hidden" });
      ocu.addRow(["Geologia (GEOL_GEOL)"]);
      ocu.addRow(["rocha"]);
      wb.addWorksheet("Ábaco ção").addRow(["x"]);
      return gravar(wb);
    },
  },
  {
    nome: "duas abas filhas com cabeçalho AGS4 (ordem das abas na saída)",
    montar: async () => {
      const wb = new ExcelJS.Workbook();
      const g = wb.addWorksheet("GEOL");
      g.addRow(["Furo (LOCA_ID)", "Rocha (GEOL_DESC)"]);
      g.addRow(["F1", "granito"]);
      const l = wb.addWorksheet("LOCA");
      l.addRow(["Furo (LOCA_ID)", "Tipo (LOCA_TYPE)"]);
      l.addRow(["F1", "SP"]);
      l.addRow(["F2", "TP"]);
      const s = wb.addWorksheet("SAMP");
      s.addRow(["Furo (LOCA_ID)", "Amostra (SAMP_ID)"]);
      s.addRow(["F1", "A1"]);
      return gravar(wb);
    },
  },
  {
    nome: "aba Malha em segundo lugar (a malha prefere o nome; a sondagem usa LOCA)",
    montar: async () => {
      const wb = new ExcelJS.Workbook();
      const a = wb.addWorksheet("LOCA");
      a.addRow(CABECALHO);
      a.addRow(["loca", 1, 2, 3]);
      const m = wb.addWorksheet("Malha");
      m.addRow(["Rodovia", "Km", "Zona"]);
      m.addRow(["BR-000/XX", 10.5, "Rural"]);
      return gravar(wb);
    },
  },
  {
    nome: "aba LOCA faltando (só abas alheias)",
    montar: async () => {
      const wb = new ExcelJS.Workbook();
      wb.addWorksheet("Outra").addRow(["x"]);
      return gravar(wb);
    },
  },
  {
    nome: "aba LOCA vazia",
    montar: async () => {
      const wb = new ExcelJS.Workbook();
      wb.addWorksheet("LOCA");
      return gravar(wb);
    },
  },
  {
    nome: "só o cabeçalho",
    montar: aba(() => {}),
  },
  {
    nome: "texto em shared strings com espaços preservados e caracteres de XML",
    montar: aba((ws) => {
      ws.addRow(["  inicio", "fim  ", " ambos ", "a  b"]);
      ws.addRow(["&amp;", "<tag>", "]]>", "a\r\nb"]);
      ws.addRow(["linha1\nlinha2", "\ttab", " nbsp ", "​zw"]);
    }),
  },
  {
    nome: "nomes de coluna duplicados com cabeçalho vazio",
    montar: async () => {
      const wb = new ExcelJS.Workbook();
      const ws = wb.addWorksheet("LOCA");
      ws.addRow(["Codigo (COD)", "Codigo (COD)", "Valor (VAL)"]);
      ws.addRow(["a", "b", "c"]);
      return gravar(wb);
    },
  },
  {
    nome: "texto direto na célula (inlineStr) e resultado de fórmula t=str",
    montar: async () => {
      const base = await aba((ws) => {
        ws.addRow(["a", "b", "c", "d"]);
      })();
      return remendar(base, "xl/worksheets/sheet1.xml", (xml) =>
        xml.replace(
          "</sheetData>",
          '<row r="9"><c r="A9" t="inlineStr"><is><t xml:space="preserve">  direto  </t></is></c><c r="B9" t="inlineStr"><is><r><t>ri</t></r><r><t>co</t></r></is></c><c r="C9" t="str"><f>A1</f><v>res</v></c></row></sheetData>'
        )
      );
    },
  },
];

/**
 * Casos em que o SheetJS NÃO repete o exceljs, de propósito ou por limite da biblioteca. Em todos o
 * efeito a jusante é nulo ou é uma correção (ver o relatório): o teste fixa os DOIS comportamentos.
 */
export interface CasoDivergente extends CasoCorpus {
  /** O que o exceljs fazia (a referência) e o que o leitor novo faz, para documentar a diferença. */
  antes: string;
  agora: string;
}

export const CASOS_DIVERGENTES: CasoDivergente[] = [
  {
    nome: "fórmula com valor em cache 0 ou texto vazio",
    antes: "o exceljs perdia o resultado 0 e o vazio (`if (model.value)` falso): lia vazio",
    agora: "lê 0 (número) e vazio, o valor que está no arquivo",
    montar: aba((ws) => {
      ws.addRow(["c", { formula: "A1", result: "" }, { formula: "B1", result: 0 }, "x"]);
    }),
  },
  {
    nome: "linha só com fórmula sem valor em cache",
    antes: "contava como linha com valor (a célula existia): saía uma linha toda vazia",
    agora: "a linha não existe (o SheetJS descarta a fórmula sem valor); a linha toda vazia já era ignorada a jusante",
    montar: aba((ws) => {
      ws.addRow(["a", 1, 2, 3]);
      ws.addRow([{ formula: "SUM(B2:B3)" } as ExcelJS.CellValue]);
      ws.addRow(["b", 4, 5, 6]);
    }),
  },
  {
    nome: "texto direto (inlineStr) vazio e célula sem valor",
    antes: "inlineStr vazio lia null (malha) e `<c>` sem valor e sem estilo contava como mesclada",
    agora: "inlineStr vazio lê \"\" (malha) e a célula sem valor (`<v></v>`) lê \"\"; vazio e null são o mesmo a jusante",
    montar: async () => {
      const base = await aba((ws) => {
        ws.addRow(["a", "b", "c", "d"]);
      })();
      return remendar(base, "xl/worksheets/sheet1.xml", (xml) =>
        xml.replace(
          "</sheetData>",
          '<row r="8"><c r="A8" t="inlineStr"><is><t></t></is></c><c r="C8" t="str"><v></v></c></row></sheetData>'
        )
      );
    },
  },
];
