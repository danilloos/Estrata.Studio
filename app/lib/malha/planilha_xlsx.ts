import "server-only";
import ExcelJS from "exceljs";
import { NOME_PRODUTO } from "@/lib/brand";
import { logger } from "@/lib/logger";
import { MENSAGEM_FORA_DOS_LIMITES, MENSAGEM_NAO_E_XLSX, verificarLimitesXlsx } from "@/lib/planilha/limites_xlsx";
import { lerXlsx, type AbaXlsx, type ValorXlsx } from "@/lib/planilha/ler_xlsx";
import { MOTIVO_NAO_ZIP, verificarZip } from "@/lib/planilha/zip";
import {
  montarPlanilha,
  type LinhaPlanilha,
  type MarcoPlanilha,
  type ValorCelula,
} from "@/lib/domain/malha/planilha";

/**
 * Arquivo xlsx da malha (T-169 f4), só no servidor: a GERAÇÃO usa o exceljs; a LEITURA de arquivo
 * enviado usa o SheetJS (lib/planilha/ler_xlsx.ts).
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
    throw new ErroPlanilha(motivoZip === MOTIVO_NAO_ZIP ? MENSAGEM_NAO_E_XLSX : MENSAGEM_FORA_DOS_LIMITES);
  }

  // Antes de a biblioteca ver o arquivo: uma faixa gigante (ex.: mesclagem A1:XFD1048576) esgota a memória.
  const motivoLimites = await verificarLimitesXlsx(bytes);
  if (motivoLimites) {
    logger.warn({ motivo: motivoLimites }, "[malha.planilha_xlsx] planilha fora dos limites");
    throw new ErroPlanilha(MENSAGEM_FORA_DOS_LIMITES);
  }

  let abas: AbaXlsx[];
  try {
    abas = lerXlsx(bytes);
  } catch {
    throw new ErroPlanilha("O arquivo não é uma planilha .xlsx válida.");
  }

  const ws = abas.find((a) => a.nome === ABA) ?? abas[0];
  if (!ws) throw new ErroPlanilha("A planilha está vazia.");

  // Cabeçalho = linha 1; colunas sem valor no meio viram "".
  const celulas1 = ws.porNumero.get(1)?.celulas;
  const cabecalho: string[] = [];
  for (let coluna = 1; coluna <= Math.max(0, ...(celulas1?.keys() ?? [])); coluna++) {
    cabecalho[coluna - 1] = String(valorDaCelula(celulas1?.get(coluna) ?? null) ?? "").trim();
  }

  const linhas: LinhaPlanilha[] = [];
  for (const { numero, celulas } of ws.linhas) {
    if (numero === 1) continue;
    const valores: Record<string, ValorCelula> = {};
    cabecalho.forEach((h, i) => {
      if (h) valores[h] = valorDaCelula(celulas.get(i + 1) ?? null);
    });
    linhas.push({ linha: numero, valores });
  }

  return { cabecalho, linhas };
}

/** Célula lida → valor simples (data em ISO, erro de célula vira null). */
function valorDaCelula(v: ValorXlsx): ValorCelula {
  if (v === null || v === undefined) return null;
  if (typeof v === "string" || typeof v === "number" || typeof v === "boolean") return v;
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  return null;
}
