import ExcelJS from "exceljs";
import type { LinhaBruta } from "@/lib/domain/sondagem/planilha";
import { ABAS_PLANILHA, type AbaPlanilha } from "@/lib/domain/sondagem/planilha_colunas";
import type { LinhaPlanilha, ValorCelula } from "@/lib/domain/malha/planilha";

/**
 * REFERÊNCIA CONGELADA do comportamento dos leitores quando liam com o exceljs (antes da troca
 * para o SheetJS). É o oráculo dos testes de paridade: copia, sem alterar a lógica, o miolo de
 * `lerArquivoSondagens` e de `lerPlanilhaMalha` depois das conferências de zip e de limites.
 * Não é usada em produção; o exceljs continua instalado porque a GERAÇÃO das planilhas o usa.
 */

const AGS4 = /\([A-Za-z0-9_]+\)\s*$/;

export function textoRef(v: ExcelJS.CellValue): string {
  if (v === null || v === undefined) return "";
  if (typeof v === "string") return v.trim();
  if (typeof v === "number") return Number.isFinite(v) ? String(v) : "";
  if (typeof v === "boolean") return v ? "Sim" : "Não";
  if (v instanceof Date) {
    if (v.getUTCFullYear() < 1901) return `${String(v.getUTCHours()).padStart(2, "0")}:${String(v.getUTCMinutes()).padStart(2, "0")}`;
    return v.toISOString().slice(0, 10);
  }
  if (typeof v === "object") {
    if ("result" in v) return textoRef(v.result as ExcelJS.CellValue);
    if ("richText" in v) return v.richText.map((t) => t.text).join("").trim();
    if ("text" in v) return String(v.text).trim();
    if ("error" in v) return "";
  }
  return "";
}

/** Resultado da referência: linhas ou a mensagem do erro (para comparar também os casos recusados). */
export type Ref<T> = { ok: true; valor: T } | { ok: false; erro: string };

export async function refSondagem(bytes: Buffer): Promise<Ref<LinhaBruta[]>> {
  const wb = new ExcelJS.Workbook();
  try {
    await wb.xlsx.load(bytes as unknown as ArrayBuffer);
  } catch {
    return { ok: false, erro: "corrompido" };
  }
  const abas = new Map<AbaPlanilha, ExcelJS.Worksheet>();
  for (const ws of wb.worksheets) {
    const nome = ws.name.trim().toUpperCase() as AbaPlanilha;
    if ((ABAS_PLANILHA as readonly string[]).includes(nome) && !abas.has(nome)) abas.set(nome, ws);
  }
  const loca = abas.get("LOCA");
  if (!loca) return { ok: false, erro: "sem LOCA" };

  const out: LinhaBruta[] = [];
  for (const [aba, ws] of abas) {
    let melhor = { linha: 1, achados: -1 };
    for (let r = 1; r <= Math.min(5, ws.rowCount); r++) {
      let n = 0;
      ws.getRow(r).eachCell((c) => {
        if (AGS4.test(textoRef(c.value))) n++;
      });
      if (n > melhor.achados) melhor = { linha: r, achados: n };
    }
    const cabecalho: string[] = [];
    ws.getRow(melhor.linha).eachCell({ includeEmpty: false }, (c, i) => {
      cabecalho[i - 1] = textoRef(c.value);
    });
    ws.eachRow((row, numero) => {
      if (numero <= melhor.linha) return;
      const valores: Record<string, string> = {};
      cabecalho.forEach((h, i) => {
        if (h) valores[h] = textoRef(row.getCell(i + 1).value);
      });
      out.push({ aba, linha: numero, valores });
    });
  }
  return { ok: true, valor: out };
}

/** Quantidade de linhas com valor por aba (a referência de `actualRowCount`). */
export async function refLinhasComValor(bytes: Buffer): Promise<Record<string, number>> {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(bytes as unknown as ArrayBuffer);
  return Object.fromEntries(wb.worksheets.map((ws) => [ws.name, ws.actualRowCount]));
}

function valorRef(v: ExcelJS.CellValue): ValorCelula {
  if (v === null || v === undefined) return null;
  if (typeof v === "string" || typeof v === "number" || typeof v === "boolean") return v;
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  if (typeof v === "object") {
    if ("result" in v) return valorRef(v.result as ExcelJS.CellValue);
    if ("richText" in v) return v.richText.map((t) => t.text).join("");
    if ("text" in v) return String(v.text);
    if ("error" in v) return null;
  }
  return null;
}

export async function refMalha(bytes: Buffer): Promise<Ref<{ cabecalho: string[]; linhas: LinhaPlanilha[] }>> {
  const wb = new ExcelJS.Workbook();
  try {
    await wb.xlsx.load(bytes as unknown as ArrayBuffer);
  } catch {
    return { ok: false, erro: "corrompido" };
  }
  const ws = wb.getWorksheet("Malha") ?? wb.worksheets[0];
  if (!ws) return { ok: false, erro: "vazia" };

  const cabecalho: string[] = [];
  ws.getRow(1).eachCell({ includeEmpty: true }, (celula, coluna) => {
    cabecalho[coluna - 1] = String(valorRef(celula.value) ?? "").trim();
  });
  const linhas: LinhaPlanilha[] = [];
  ws.eachRow((row, numero) => {
    if (numero === 1) return;
    const valores: Record<string, ValorCelula> = {};
    cabecalho.forEach((h, i) => {
      if (h) valores[h] = valorRef(row.getCell(i + 1).value);
    });
    linhas.push({ linha: numero, valores });
  });
  return { ok: true, valor: { cabecalho: cabecalho.map((h) => h ?? ""), linhas } };
}
