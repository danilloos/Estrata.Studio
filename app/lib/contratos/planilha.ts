import "server-only";
import { detectarMimeArquivo, MIME_XLSX } from "@/lib/anexo/tipo";
import { semAcento } from "@/lib/domain/format";
import { parseNumeroPtBr } from "@/lib/form/parse-form-value";
import { logger } from "@/lib/logger";
import { lerXlsx, type ValorXlsx } from "@/lib/planilha/ler_xlsx";
import { MENSAGEM_FORA_DOS_LIMITES, MENSAGEM_NAO_E_XLSX, verificarLimitesXlsx } from "@/lib/planilha/limites_xlsx";
import { verificarZip } from "@/lib/planilha/zip";
import { IMPORTACAO_MAX_BYTES } from "@/lib/sondagem/planilha_xlsx";
import { MSG_IMPORTACAO_GRANDE } from "@/lib/sondagem/schema";
import { PRECO_MAX, QUANTIDADE_MAX, UNIDADES_SERVICO, type LinhaImportacao, type ProblemaPlanilha, type UnidadeServico } from "./schema";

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

/**
 * Tem mais casas decimais do que o banco guarda? Não arredonda: o valor da planilha segue como veio.
 * Número de célula pode trazer ruído de ponto flutuante (12,35 lido como 12.350000000000001 ou 0,1+0,2): conta pela forma
 * curta do número e, se passar do limite, só confirma quando o resto é maior que o ruído do tipo double.
 */
function temCasasDemais(n: number, casas: number): boolean {
  const texto = String(n);
  const mantissa = texto.includes("e") ? "" : texto;
  if (mantissa && (mantissa.split(".")[1]?.length ?? 0) <= casas) return false;
  const escalado = Math.abs(n) * 10 ** casas;
  return Math.abs(escalado - Math.round(escalado)) > 1e-7 + escalado * 4.5e-16;
}

function problemaNumero(n: number | null, rotulo: "Quantidade" | "Preço", casas: number, max: number): string | null {
  if (n === null || n <= 0) return `${rotulo} precisa ser um número maior que zero.`;
  if (n > max) return `${rotulo} grande demais para o cadastro.`;
  if (temCasasDemais(n, casas)) return `${rotulo} com mais de ${casas} casas decimais.`;
  return null;
}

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
    const problemaQtd = problemaNumero(qtd, "Quantidade", 3, QUANTIDADE_MAX);
    if (problemaQtd) msgs.push(problemaQtd);
    const problemaPreco = problemaNumero(preco, "Preço", 4, PRECO_MAX);
    if (problemaPreco) msgs.push(problemaPreco);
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
      // Só tira o ruído de ponto flutuante que a conferência aceitou: o banco recusa mais de 3 e 4 casas.
      quantidade: Number((qtd as number).toFixed(3)),
      preco: Number((preco as number).toFixed(4)),
      aditivo: aditivo === "" ? null : aditivo,
      linha: l.numero,
    });
  }
  if (linhas.length === 0 && problemas.length === 0) return falha("A planilha não tem nenhum serviço. Confira se as linhas abaixo dos títulos estão preenchidas.");
  return { linhas, problemas };
}
