import { createHash } from "node:crypto";
import { detectarMimeArquivo, MIME_XLSX } from "@/lib/anexo/tipo";
import { lerXlsx } from "@/lib/planilha/ler_xlsx";
import { MENSAGEM_FORA_DOS_LIMITES, MENSAGEM_NAO_E_XLSX, verificarLimitesXlsx } from "@/lib/planilha/limites_xlsx";
import { verificarZip } from "@/lib/planilha/zip";
import { IMPORTACAO_MAX_BYTES } from "@/lib/sondagem/planilha_xlsx";
import { lerLeituras, reconhecerFormato } from "./planilhas";
import type { Formato, LeituraLida, ProblemaLinha } from "./schema";

/**
 * Trecho da importação que só gasta CPU: confere o arquivo, abre o xlsx, reconhece o formato, lê as leituras e calcula o hash.
 * Roda dentro de um worker (`leitura.worker.ts`, chamado por `lerNoWorker` em `leitura_worker.ts`): com 0,15 CPU um xlsx de
 * 5.000 linhas parava o laço de eventos por 5 a 8 s e o `/api/health` falhava. Não toca banco nem `logger`: o que a principal
 * deve registrar volta em `aviso`. O resultado é só dado (passa por structured clone).
 */

export type Leitura =
  | { ok: true; hash: string; formato: Formato; leituras: LeituraLida[]; problemas: ProblemaLinha[]; abasPuladas: string[] }
  | { ok: false; error: string; aviso?: { mensagem: string; motivo: string } };

export async function lerArquivo(bytes: Buffer, nome: string): Promise<Leitura> {
  if (bytes.length === 0) return { ok: false, error: "O arquivo está vazio." };
  if (bytes.length > IMPORTACAO_MAX_BYTES) return { ok: false, error: "O arquivo passa de 10 MB. Divida a planilha em mais de um arquivo." };
  if (detectarMimeArquivo(new Uint8Array(bytes.subarray(0, 16)), nome) !== MIME_XLSX) return { ok: false, error: MENSAGEM_NAO_E_XLSX };

  // Antes de a biblioteca ver o arquivo: um xlsx pequeno pode descompactar para gigabytes.
  const visto = new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const motivoZip = verificarZip(visto);
  if (motivoZip) {
    return {
      ok: false,
      error: "A planilha é grande demais para importar. Remova abas e linhas sobrando ou divida em mais de um arquivo.",
      aviso: { mensagem: "[pavimento.importar] zip recusado", motivo: motivoZip },
    };
  }
  const motivoLimites = await verificarLimitesXlsx(bytes);
  if (motivoLimites) {
    return { ok: false, error: MENSAGEM_FORA_DOS_LIMITES, aviso: { mensagem: "[pavimento.importar] planilha fora dos limites", motivo: motivoLimites } };
  }
  let abas;
  try {
    abas = lerXlsx(bytes);
  } catch {
    return { ok: false, error: "Não foi possível abrir a planilha: o arquivo está corrompido ou protegido." };
  }

  const formato = reconhecerFormato(abas);
  if (!formato) {
    return {
      ok: false,
      error: "Não reconheci o formato do arquivo. Use o modelo padrão, ou as planilhas de IRI, ATR ou FWD, sem misturar formatos.",
    };
  }
  const { leituras, problemas, abasPuladas } = lerLeituras(abas, formato);
  if (leituras.length === 0 && problemas.length === 0) {
    return { ok: false, error: "O arquivo não tem nenhuma leitura. Confira se as linhas de dados estão preenchidas." };
  }
  return { ok: true, hash: createHash("sha256").update(bytes).digest("hex"), formato, leituras, problemas, abasPuladas };
}
