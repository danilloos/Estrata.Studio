import "server-only";
import ExcelJS from "exceljs";
import { inflateRawSync } from "node:zlib";
import { logger } from "@/lib/logger";
import { detectarMimeArquivo, MIME_XLSX } from "@/lib/anexo/tipo";
import { MENSAGEM_FORA_DOS_LIMITES, verificarLimitesXlsx } from "@/lib/planilha/limites_xlsx";
import type { LinhaBruta } from "@/lib/domain/sondagem/planilha";
import {
  ABAS_PLANILHA,
  MAX_FILHAS_IMPORTACAO,
  MAX_FUROS_IMPORTACAO,
  type AbaPlanilha,
} from "@/lib/domain/sondagem/planilha_colunas";

/**
 * Leitura do xlsx de sondagens (T-193 Task 9) — só a parte com exceljs, no servidor.
 * Colunas e regras vivem em lib/domain/sondagem/planilha(_colunas).ts. Aqui: assinatura
 * do arquivo, limites, e a normalização das células (número, data, rich text, fórmula)
 * para texto. Quem valida é o parser puro.
 */

export const IMPORTACAO_MAX_BYTES = 10 * 1024 * 1024;
/** Tetos de tamanho DESCOMPACTADO, lidos do diretório central do zip antes de qualquer inflate. */
// Uma planilha de 200 furos descompacta para menos de 1 MB: os tetos ficam folgados e baratos.
export const IMPORTACAO_MAX_DESCOMPACTADO_BYTES = 15 * 1024 * 1024;
export const IMPORTACAO_MAX_ENTRADA_BYTES = 10 * 1024 * 1024;
const MAX_ENTRADAS_ZIP = 200;

export interface LimitesArquivo {
  maxDescompactadoBytes?: number;
  maxEntradaBytes?: number;
  maxEntradas?: number;
}

interface EntradaZip {
  local: number;
  ini: number;
  comp: number;
  decl: number;
  metodo: number;
}

/**
 * Confere o zip INFLANDO de verdade cada entrada com teto (`maxOutputLength`), antes de o exceljs
 * ver o arquivo. Os tamanhos declarados são controlados por quem enviou; o único número confiável
 * é o que sai do inflate. Devolve o motivo da recusa (para log) ou `null` se o zip é aceitável.
 * Recusa: arquivo que não começa na assinatura do primeiro local header ou com bytes entre os blocos (o diretório central
 * tem de terminar exatamente no EOCD: sem prefixo nem vão, para o JSZip ler o mesmo que lemos),
 * zip64/multidisco, entrada cifrada, método diferente de 0/8, local header inválido ou com nome
 * diferente do central, dados fora do arquivo, inflate acima do teto, tamanho real ≠ declarado,
 * total ou número de entradas acima do teto. Cada buffer inflado é descartado na hora.
 *
 * Antes de inflar qualquer coisa (1ª passada, só leitura de cabeçalhos): a soma dos tamanhos
 * comprimidos não pode passar do corpo do arquivo (bytes antes do diretório central) e os
 * intervalos `[local header, fim dos dados)` das entradas não podem se sobrepor. Sem isso,
 * centenas de entradas apontando para o MESMO blob (blocos stored vazios, total inflado ≈ 0)
 * fariam centenas de inflates síncronos de ~10 MB por requisição.
 */
export function verificarZip(bytes: Uint8Array, limites: LimitesArquivo = {}): string | null {
  const maxTotal = limites.maxDescompactadoBytes ?? IMPORTACAO_MAX_DESCOMPACTADO_BYTES;
  const maxEntrada = limites.maxEntradaBytes ?? IMPORTACAO_MAX_ENTRADA_BYTES;
  const maxEntradas = limites.maxEntradas ?? MAX_ENTRADAS_ZIP;
  const n = bytes.byteLength;
  const dv = new DataView(bytes.buffer, bytes.byteOffset, n);
  if (n < 22 || dv.getUint32(0, true) !== 0x04034b50) return "não começa em PK 03 04";
  let eocd = -1;
  for (let i = n - 22; i >= Math.max(0, n - 22 - 0xffff); i--) {
    if (dv.getUint32(i, true) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) return "sem EOCD";
  if (dv.getUint16(eocd + 4, true) !== 0 || dv.getUint16(eocd + 6, true) !== 0) return "zip multidisco";
  const entradas = dv.getUint16(eocd + 10, true);
  if (dv.getUint16(eocd + 8, true) !== entradas) return "contagem de entradas inconsistente";
  const tamanhoCd = dv.getUint32(eocd + 12, true);
  const inicioCd = dv.getUint32(eocd + 16, true);
  if (entradas === 0xffff || tamanhoCd === 0xffffffff || inicioCd === 0xffffffff) return "zip64";
  if (entradas > maxEntradas) return `entradas demais (${entradas})`;
  if (inicioCd + tamanhoCd !== eocd) return "diretório central não termina no EOCD";

  // 1ª passada: cabeçalhos, soma comprimida e intervalos — nenhum inflate.
  const lidas: EntradaZip[] = [];
  let pos = inicioCd;
  let somaComprimida = 0;
  for (let k = 0; k < entradas; k++) {
    if (pos + 46 > eocd || dv.getUint32(pos, true) !== 0x02014b50) return "entrada do diretório central inválida";
    const flags = dv.getUint16(pos + 8, true);
    const metodo = dv.getUint16(pos + 10, true);
    const comp = dv.getUint32(pos + 20, true);
    const decl = dv.getUint32(pos + 24, true);
    const nomeLen = dv.getUint16(pos + 28, true);
    const proximo = pos + 46 + nomeLen + dv.getUint16(pos + 30, true) + dv.getUint16(pos + 32, true);
    const local = dv.getUint32(pos + 42, true);
    if (proximo > eocd) return "diretório central truncado";
    if (comp === 0xffffffff || decl === 0xffffffff || local === 0xffffffff) return "zip64";
    if (flags & 1) return "entrada cifrada";
    if (metodo !== 0 && metodo !== 8) return `método de compressão ${metodo}`;
    if (decl > maxEntrada) return "entrada declarada acima do teto";
    somaComprimida += comp;
    if (somaComprimida > inicioCd) return "soma dos tamanhos comprimidos maior que o corpo do arquivo";
    if (local + 30 > inicioCd || dv.getUint32(local, true) !== 0x04034b50) return "local header inválido";
    const nomeLocalLen = dv.getUint16(local + 26, true);
    if (nomeLocalLen !== nomeLen || dv.getUint16(local + 8, true) !== metodo) return "local header diverge do central";
    const nomeCentral = bytes.subarray(pos + 46, pos + 46 + nomeLen);
    const nomeLocal = bytes.subarray(local + 30, local + 30 + nomeLen);
    if (Buffer.compare(nomeCentral, nomeLocal) !== 0) return "nome do local header diverge do central";
    const ini = local + 30 + nomeLen + dv.getUint16(local + 28, true);
    if (ini + comp > inicioCd) return "dados comprimidos fora dos limites";
    lidas.push({ local, ini, comp, decl, metodo });
    pos = proximo;
  }
  if (pos !== eocd) return "bytes sobrando no diretório central";
  const porOffset = [...lidas].sort((a, b) => a.local - b.local);
  for (let k = 1; k < porOffset.length; k++) {
    const anterior = porOffset[k - 1];
    if (anterior.ini + anterior.comp > porOffset[k].local) return "entradas sobrepostas no arquivo";
  }

  // 2ª passada: tamanho REAL inflado, com teto.
  let total = 0;
  for (const { ini, comp, decl, metodo } of lidas) {
    let real: number;
    if (metodo === 0) {
      real = comp;
    } else {
      try {
        // Teto = o declarado: passar dele já é divergência (e para o inflate cedo).
        real = inflateRawSync(bytes.subarray(ini, ini + comp), { maxOutputLength: Math.max(1, Math.min(maxEntrada, decl)) }).length;
      } catch (e) {
        return (e as { code?: string }).code === "ERR_BUFFER_TOO_LARGE" || e instanceof RangeError
          ? "inflate passou do teto/declarado"
          : "deflate inválido";
      }
    }
    if (real > maxEntrada) return "entrada acima do teto";
    if (real !== decl) return "tamanho real diferente do declarado";
    total += real;
    if (total > maxTotal) return "total descompactado acima do teto";
  }
  return null;
}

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

  // Antes de o exceljs ver o arquivo: um xlsx pequeno pode descompactar para gigabytes.
  const motivo = verificarZip(new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength), limites);
  if (motivo) {
    logger.warn({ motivo }, "[sondagem.planilha_xlsx] zip recusado");
    throw new ErroPlanilhaSondagens(
      "A planilha é grande demais para importar (o conteúdo descompactado passa do limite). Remova abas e linhas sobrando ou divida em lotes de até 200 furos."
    );
  }

  // Um xlsx pequeno também pode pedir ao exceljs faixas de milhões de células (mesclagem, validação...).
  const motivoLimites = await verificarLimitesXlsx(bytes);
  if (motivoLimites) {
    logger.warn({ motivo: motivoLimites }, "[sondagem.planilha_xlsx] planilha fora dos limites");
    throw new ErroPlanilhaSondagens(MENSAGEM_FORA_DOS_LIMITES);
  }

  const wb = new ExcelJS.Workbook();
  try {
    // O cast cobre a divergência dos tipos de Buffer entre @types/node e exceljs.
    await wb.xlsx.load(bytes as unknown as ArrayBuffer);
  } catch {
    throw new ErroPlanilhaSondagens("Não foi possível abrir a planilha: o arquivo está corrompido ou protegido.");
  }

  const abas = new Map<AbaPlanilha, ExcelJS.Worksheet>();
  for (const ws of wb.worksheets) {
    const nome = ws.name.trim().toUpperCase() as AbaPlanilha;
    if ((ABAS_PLANILHA as readonly string[]).includes(nome) && !abas.has(nome)) abas.set(nome, ws);
  }
  const loca = abas.get("LOCA");
  if (!loca) throw new ErroPlanilhaSondagens("A planilha não tem a aba LOCA (use o modelo).");

  // Limites antes de montar qualquer linha.
  const linhasDe = (ws: ExcelJS.Worksheet) => Math.max(0, ws.actualRowCount - 1);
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
    for (let r = 1; r <= Math.min(5, ws.rowCount); r++) {
      let n = 0;
      ws.getRow(r).eachCell((c) => {
        if (AGS4.test(textoDaCelula(c.value))) n++;
      });
      if (n > melhor.achados) melhor = { linha: r, achados: n };
    }
    const cabecalho: string[] = [];
    ws.getRow(melhor.linha).eachCell({ includeEmpty: false }, (c, i) => {
      cabecalho[i - 1] = textoDaCelula(c.value);
    });

    ws.eachRow((row, numero) => {
      if (numero <= melhor.linha) return;
      const valores: Record<string, string> = {};
      cabecalho.forEach((h, i) => {
        if (h) valores[h] = textoDaCelula(row.getCell(i + 1).value);
      });
      out.push({ aba, linha: numero, valores });
    });
  }
  return out;
}

/** Célula do exceljs → texto (fórmula pelo resultado, rich text pelo texto, data em ISO). */
export function textoDaCelula(v: ExcelJS.CellValue): string {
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
