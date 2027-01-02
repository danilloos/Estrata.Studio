import "server-only";
import { detectarMimeArquivo, MIME_XLSX } from "@/lib/anexo/tipo";
import { parseNumeroPtBr } from "@/lib/form/parse-form-value";
import { logger } from "@/lib/logger";
import { lerXlsx, type ValorXlsx } from "@/lib/planilha/ler_xlsx";
import { MENSAGEM_FORA_DOS_LIMITES, MENSAGEM_NAO_E_XLSX, verificarLimitesXlsx } from "@/lib/planilha/limites_xlsx";
import { verificarZip } from "@/lib/planilha/zip";
import { IMPORTACAO_MAX_BYTES } from "@/lib/sondagem/planilha_xlsx";
import { MSG_IMPORTACAO_GRANDE } from "@/lib/sondagem/schema";
import { UNIDADES_SERVICO, type LinhaImportacao, type ProblemaPlanilha, type UnidadeServico } from "./schema";

/**
 * Leitura da planilha de serviços e preços de um contrato. Só lê e confere; quem grava é a função do banco.
 * Primeira aba, primeira linha = títulos (sem acento e sem diferença de caixa): codigo, descricao, unidade, quantidade, preco
 * e, se quiser, aditivo. Uma linha com problema não derruba as outras: cada uma volta com o seu número na planilha.
 */

export interface LinhaLida extends LinhaImportacao {
  /** Número da linha na planilha (a primeira de dados é a 2). */
  linha: number;
}

export interface PlanilhaServicos {
  linhas: LinhaLida[];
  problemas: ProblemaPlanilha[];
  /** Erro do arquivo inteiro (não é planilha, falta coluna, sem serviço). Quando existe, `linhas` vem vazia. */
  erro?: string;
}

const OBRIGATORIAS = ["codigo", "descricao", "unidade", "quantidade", "preco"] as const;

const falha = (erro: string): PlanilhaServicos => ({ linhas: [], problemas: [], erro });

const semAcento = (s: string) =>
  s
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .trim()
    .toLowerCase();

function texto(v: ValorXlsx | undefined): string {
  if (v == null || typeof v === "object") return "";
  return String(v).trim();
}

function numero(v: ValorXlsx | undefined): number | null {
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  if (typeof v !== "string") return null;
  const n = parseNumeroPtBr(v);
  return n === null || Number.isNaN(n) ? null : n;
}

function unidade(v: ValorXlsx | undefined): UnidadeServico | null {
  const u = texto(v)
    .toLowerCase()
    .replace(/[\s.·]/g, "")
    .replace("²", "2")
    .replace("³", "3");
  return (UNIDADES_SERVICO as readonly string[]).includes(u) ? (u as UnidadeServico) : null;
}

const arredondar = (n: number, casas: number) => Number(n.toFixed(casas));

export async function lerPlanilhaServicos(bytes: Buffer, nome: string): Promise<PlanilhaServicos> {
  if (bytes.length === 0) return falha("O arquivo está vazio.");
  if (bytes.length > IMPORTACAO_MAX_BYTES) return falha(MSG_IMPORTACAO_GRANDE);
  if (detectarMimeArquivo(new Uint8Array(bytes.subarray(0, 16)), nome) !== MIME_XLSX) return falha(MENSAGEM_NAO_E_XLSX);

  // Antes de a biblioteca ver o arquivo: um xlsx pequeno pode descompactar para gigabytes.
  const motivoZip = verificarZip(new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength));
  if (motivoZip) {
    logger.warn({ motivo: motivoZip }, "[contratos.planilha] zip recusado");
    return falha("A planilha é grande demais para importar. Remova abas e linhas sobrando ou divida em mais de um arquivo.");
  }
  const motivoLimites = await verificarLimitesXlsx(bytes);
  if (motivoLimites) {
    logger.warn({ motivo: motivoLimites }, "[contratos.planilha] planilha fora dos limites");
    return falha(MENSAGEM_FORA_DOS_LIMITES);
  }
  let aba;
  try {
    aba = lerXlsx(bytes)[0];
  } catch {
    return falha("Não foi possível abrir a planilha: o arquivo está corrompido ou protegido.");
  }
  if (!aba || aba.linhas.length === 0) return falha("A planilha está vazia.");

  const [cabecalho, ...dados] = aba.linhas;
  const coluna = new Map<string, number>();
  for (const [indice, valor] of cabecalho.celulas) {
    const titulo = semAcento(texto(valor));
    if (titulo && !coluna.has(titulo)) coluna.set(titulo, indice);
  }
  const faltam = OBRIGATORIAS.filter((c) => !coluna.has(c));
  if (faltam.length > 0) {
    return falha(`Faltam colunas na primeira linha da planilha: ${faltam.join(", ")}. Use os títulos codigo, descricao, unidade, quantidade, preco e, se houver, aditivo.`);
  }
  const noCampo = (linha: { celulas: Map<number, ValorXlsx> }, titulo: string) => {
    const i = coluna.get(titulo);
    return i === undefined ? undefined : (linha.celulas.get(i) ?? undefined);
  };

  const linhas: LinhaLida[] = [];
  const problemas: ProblemaPlanilha[] = [];
  const chaves = new Map<string, number>();
  for (const l of dados) {
    const codigo = texto(noCampo(l, "codigo"));
    const descricao = texto(noCampo(l, "descricao"));
    const aditivo = texto(noCampo(l, "aditivo"));
    const un = unidade(noCampo(l, "unidade"));
    const qtd = numero(noCampo(l, "quantidade"));
    const preco = numero(noCampo(l, "preco"));
    const vazia = [codigo, descricao, aditivo, texto(noCampo(l, "unidade")), texto(noCampo(l, "quantidade")), texto(noCampo(l, "preco"))].every((t) => t === "");
    if (vazia) continue;

    const msgs: string[] = [];
    if (!codigo) msgs.push("Código vazio.");
    else if (codigo.length > 60) msgs.push("Código com mais de 60 caracteres.");
    if (!descricao) msgs.push("Descrição vazia.");
    else if (descricao.length > 500) msgs.push("Descrição com mais de 500 caracteres.");
    if (aditivo.length > 60) msgs.push("Aditivo com mais de 60 caracteres.");
    if (!un) msgs.push(`Unidade fora da lista (use ${UNIDADES_SERVICO.join(", ")}).`);
    if (qtd === null || qtd <= 0) msgs.push("Quantidade precisa ser um número maior que zero.");
    if (preco === null || preco <= 0) msgs.push("Preço precisa ser um número maior que zero.");
    if (msgs.length === 0) {
      const chave = JSON.stringify([codigo, aditivo]);
      const anterior = chaves.get(chave);
      if (anterior !== undefined) msgs.push(`Código e aditivo repetidos da linha ${anterior}.`);
      else chaves.set(chave, l.numero);
    }
    if (msgs.length > 0) {
      problemas.push({ linha: l.numero, mensagem: msgs.join(" ") });
      continue;
    }
    linhas.push({
      codigo,
      descricao,
      unidade: un as UnidadeServico,
      quantidade: arredondar(qtd as number, 3),
      preco: arredondar(preco as number, 4),
      aditivo: aditivo === "" ? null : aditivo,
      linha: l.numero,
    });
  }
  if (linhas.length === 0 && problemas.length === 0) return falha("A planilha não tem nenhum serviço. Confira se as linhas abaixo dos títulos estão preenchidas.");
  return { linhas, problemas };
}
