import "server-only";
import ExcelJS from "exceljs";
import { NOME_PRODUTO } from "@/lib/brand";
import { logger } from "@/lib/logger";
import { MENSAGEM_FORA_DOS_LIMITES, verificarLimitesXlsx } from "@/lib/planilha/limites_xlsx";
import { verificarZip } from "@/lib/planilha/zip";
import {
  montarPlanilha,
  type LinhaPlanilha,
  type MarcoPlanilha,
  type ValorCelula,
} from "@/lib/domain/malha/planilha";

/**
 * Arquivo xlsx da malha (T-169 f4) — a parte com exceljs, só no servidor.
 * Colunas e regras vêm de lib/domain/malha/planilha.ts (spec §T-169-Malha §7).
 */

export class ErroPlanilha extends Error {
  constructor(mensagem: string) {
    super(mensagem);
    this.name = "ErroPlanilha";
  }
}

const ABA = "Malha";

const INSTRUCOES = [
  "Como editar esta planilha",
  "",
  "1. Cada linha é um marco quilométrico da malha. A chave é Rodovia + Km — não altere essas duas colunas.",
  "2. Latitude, Longitude, Rodovia coincidente e Km coincidente são somente leitura: para mudar a posição ou o endereço de um marco, reimporte o KMZ.",
  "3. Edite livremente as demais colunas. Célula vazia APAGA o valor daquele campo.",
  "4. Pode acrescentar colunas: cada coluna nova vira um campo extra do marco.",
  "5. Linhas de marcos que não existem na malha são recusadas — marcos novos entram pelo KMZ.",
  "6. Ao reimportar, o sistema mostra tudo o que vai mudar antes de gravar.",
];

export async function gerarPlanilhaMalha(marcos: MarcoPlanilha[]): Promise<Buffer> {
  const { cabecalho, linhas } = montarPlanilha(marcos);
  const wb = new ExcelJS.Workbook();
  wb.creator = NOME_PRODUTO;

  const ws = wb.addWorksheet(ABA, { views: [{ state: "frozen", ySplit: 1 }] });
  ws.addRow(cabecalho);
  ws.getRow(1).font = { bold: true };
  for (const linha of linhas) ws.addRow(linha);
  ws.columns.forEach((c, i) => {
    c.width = Math.min(40, Math.max(10, cabecalho[i].length + 2));
  });

  const instrucoes = wb.addWorksheet("Instruções");
  for (const texto of INSTRUCOES) instrucoes.addRow([texto]);
  instrucoes.getRow(1).font = { bold: true };
  instrucoes.getColumn(1).width = 120;

  return Buffer.from(await wb.xlsx.writeBuffer());
}

export async function lerPlanilhaMalha(
  bytes: Buffer
): Promise<{ cabecalho: string[]; linhas: LinhaPlanilha[] }> {
  // Antes de tudo: estrutura do zip e tamanho REAL inflado (um xlsx pequeno pode descompactar para gigabytes).
  const motivoZip = verificarZip(new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength));
  if (motivoZip) {
    logger.warn({ motivo: motivoZip }, "[malha.planilha_xlsx] zip recusado");
    throw new ErroPlanilha(MENSAGEM_FORA_DOS_LIMITES);
  }

  // Antes de o exceljs ver o arquivo: uma faixa gigante (ex.: mesclagem A1:XFD1048576) esgota a memória.
  const motivoLimites = await verificarLimitesXlsx(bytes);
  if (motivoLimites) {
    logger.warn({ motivo: motivoLimites }, "[malha.planilha_xlsx] planilha fora dos limites");
    throw new ErroPlanilha(MENSAGEM_FORA_DOS_LIMITES);
  }

  const wb = new ExcelJS.Workbook();
  try {
    // O cast cobre a divergência dos tipos de Buffer entre @types/node e exceljs.
    await wb.xlsx.load(bytes as unknown as ArrayBuffer);
  } catch {
    throw new ErroPlanilha("O arquivo não é uma planilha .xlsx válida.");
  }

  const ws = wb.getWorksheet(ABA) ?? wb.worksheets[0];
  if (!ws) throw new ErroPlanilha("A planilha está vazia.");

  const cabecalho: string[] = [];
  ws.getRow(1).eachCell({ includeEmpty: true }, (celula, coluna) => {
    cabecalho[coluna - 1] = String(valorDaCelula(celula.value) ?? "").trim();
  });

  const linhas: LinhaPlanilha[] = [];
  ws.eachRow((row, numero) => {
    if (numero === 1) return;
    const valores: Record<string, ValorCelula> = {};
    cabecalho.forEach((h, i) => {
      if (h) valores[h] = valorDaCelula(row.getCell(i + 1).value);
    });
    linhas.push({ linha: numero, valores });
  });

  return { cabecalho: cabecalho.map((h) => h ?? ""), linhas };
}

/** Célula do exceljs → valor simples (fórmula pelo resultado, rich text pelo texto). */
function valorDaCelula(v: ExcelJS.CellValue): ValorCelula {
  if (v === null || v === undefined) return null;
  if (typeof v === "string" || typeof v === "number" || typeof v === "boolean") return v;
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  if (typeof v === "object") {
    if ("result" in v) return valorDaCelula(v.result as ExcelJS.CellValue);
    if ("richText" in v) return v.richText.map((t) => t.text).join("");
    if ("text" in v) return String(v.text);
    if ("error" in v) return null;
  }
  return null;
}
