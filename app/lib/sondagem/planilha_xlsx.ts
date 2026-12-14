import "server-only";
import type ExcelJS from "exceljs";
import { logger } from "@/lib/logger";
import { lerXlsx, type AbaXlsx, type ValorXlsx } from "@/lib/planilha/ler_xlsx";
import { detectarMimeArquivo, MIME_XLSX } from "@/lib/anexo/tipo";
import { MENSAGEM_FORA_DOS_LIMITES, verificarLimitesXlsx } from "@/lib/planilha/limites_xlsx";
import { verificarZip, type LimitesArquivo } from "@/lib/planilha/zip";
import type { LinhaBruta } from "@/lib/domain/sondagem/planilha";
import {
  ABAS_PLANILHA,
  MAX_FILHAS_IMPORTACAO,
  MAX_FUROS_IMPORTACAO,
  type AbaPlanilha,
} from "@/lib/domain/sondagem/planilha_colunas";

/**
 * Leitura do xlsx de sondagens (T-193 Task 9) — a leitura do arquivo (SheetJS) fica em lib/planilha/ler_xlsx.ts.
 * Colunas e regras vivem em lib/domain/sondagem/planilha(_colunas).ts. Aqui: assinatura
 * do arquivo, limites, e a normalização das células (número, data, rich text, fórmula)
 * para texto. Quem valida é o parser puro.
 */

export const IMPORTACAO_MAX_BYTES = 10 * 1024 * 1024;
export class ErroPlanilhaSondagens extends Error {
  constructor(mensagem: string) {
    super(mensagem);
    this.name = "ErroPlanilhaSondagens";
  }
}

const AGS4 = /\([A-Za-z0-9_]+\)\s*$/;

export async function lerArquivoSondagens(
  bytes: Buffer,
  nomeArquivo: string,
  limites: LimitesArquivo = {}
): Promise<LinhaBruta[]> {
  if (bytes.length === 0) throw new ErroPlanilhaSondagens("O arquivo está vazio.");
  if (bytes.length > IMPORTACAO_MAX_BYTES) {
    throw new ErroPlanilhaSondagens("O arquivo passa de 10 MB. Divida a planilha em mais de um arquivo.");
  }
  if (detectarMimeArquivo(new Uint8Array(bytes.subarray(0, 16)), nomeArquivo) !== MIME_XLSX) {
    throw new ErroPlanilhaSondagens("O arquivo não é uma planilha .xlsx (o conteúdo não bate com o formato).");
  }

  // Antes de a biblioteca ver o arquivo: um xlsx pequeno pode descompactar para gigabytes.
  const motivo = verificarZip(new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength), limites);
  if (motivo) {
    logger.warn({ motivo }, "[sondagem.planilha_xlsx] zip recusado");
    throw new ErroPlanilhaSondagens(
      "A planilha é grande demais para importar (o conteúdo descompactado passa do limite). Remova abas e linhas sobrando ou divida em lotes de até 200 furos."
    );
  }

  // Um xlsx pequeno também pode pedir à biblioteca faixas de milhões de células (mesclagem, validação...).
  const motivoLimites = await verificarLimitesXlsx(bytes);
  if (motivoLimites) {
    logger.warn({ motivo: motivoLimites }, "[sondagem.planilha_xlsx] planilha fora dos limites");
    throw new ErroPlanilhaSondagens(MENSAGEM_FORA_DOS_LIMITES);
  }

  let planilhas: AbaXlsx[];
  try {
    planilhas = lerXlsx(bytes);
  } catch {
    throw new ErroPlanilhaSondagens("Não foi possível abrir a planilha: o arquivo está corrompido ou protegido.");
  }

  const abas = new Map<AbaPlanilha, AbaXlsx>();
  for (const ws of planilhas) {
    const nome = ws.nome.trim().toUpperCase() as AbaPlanilha;
    if ((ABAS_PLANILHA as readonly string[]).includes(nome) && !abas.has(nome)) abas.set(nome, ws);
  }
  const loca = abas.get("LOCA");
  if (!loca) throw new ErroPlanilhaSondagens("A planilha não tem a aba LOCA (use o modelo).");

  // Limites antes de montar qualquer linha.
  const linhasDe = (ws: AbaXlsx) => Math.max(0, ws.linhas.length - 1);
  if (linhasDe(loca) > MAX_FUROS_IMPORTACAO) {
    throw new ErroPlanilhaSondagens(`A aba LOCA tem mais de ${MAX_FUROS_IMPORTACAO} furos. Divida em mais de um arquivo.`);
  }
  let filhas = 0;
  for (const [aba, ws] of abas) if (aba !== "LOCA") filhas += linhasDe(ws);
  if (filhas > MAX_FILHAS_IMPORTACAO) {
    throw new ErroPlanilhaSondagens(`As abas de camadas e ensaios passam de ${MAX_FILHAS_IMPORTACAO} linhas. Divida em mais de um arquivo.`);
  }

  const out: LinhaBruta[] = [];
  for (const [aba, ws] of abas) {
    // Cabeçalho = a primeira linha (até a 5ª) com mais células no formato "Rótulo (CÓDIGO)".
    let melhor = { linha: 1, achados: -1 };
    for (let r = 1; r <= 5; r++) {
      let n = 0;
      for (const v of ws.porNumero.get(r)?.celulas.values() ?? []) if (AGS4.test(textoDaCelula(v))) n++;
      if (n > melhor.achados) melhor = { linha: r, achados: n };
    }
    const cabecalho: string[] = [];
    for (const [i, v] of ws.porNumero.get(melhor.linha)?.celulas ?? []) cabecalho[i - 1] = textoDaCelula(v);

    for (const { numero, celulas } of ws.linhas) {
      if (numero <= melhor.linha) continue;
      const valores: Record<string, string> = {};
      cabecalho.forEach((h, i) => {
        if (h) valores[h] = textoDaCelula(celulas.get(i + 1) ?? null);
      });
      out.push({ aba, linha: numero, valores });
    }
  }
  return out;
}

/** Valor de célula → texto (data em ISO, hora pura em HH:MM). Aceita também os formatos de fórmula e rich text do exceljs. */
export function textoDaCelula(v: ExcelJS.CellValue | ValorXlsx): string {
  if (v === null || v === undefined) return "";
  if (typeof v === "string") return v.trim();
  if (typeof v === "number") return Number.isFinite(v) ? String(v) : "";
  if (typeof v === "boolean") return v ? "Sim" : "Não";
  if (v instanceof Date) {
    // Célula só de hora vem com a data-base do Excel (1899/1900).
    if (v.getUTCFullYear() < 1901) return `${String(v.getUTCHours()).padStart(2, "0")}:${String(v.getUTCMinutes()).padStart(2, "0")}`;
    return v.toISOString().slice(0, 10);
  }
  if (typeof v === "object") {
    if ("result" in v) return textoDaCelula(v.result as ExcelJS.CellValue);
    if ("richText" in v) return v.richText.map((t) => t.text).join("").trim();
    if ("text" in v) return String(v.text).trim();
    if ("error" in v) return "";
  }
  return "";
}
