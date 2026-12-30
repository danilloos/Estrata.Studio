import { z } from "@/lib/zod";
import { formatDecimal } from "@/lib/domain/format";
import {
  SUPERFICIE_SRID_FAIXAS,
  type SuperficieEstado,
  type SuperficieFase,
  type SuperficieTipo,
} from "@/lib/cadastro/superficie/schema";

/**
 * Tela `/admin/superficies`. As listas de valores (tipo, estado, fase) vêm de
 * `lib/cadastro/superficie/schema.ts`; aqui moram os rótulos em português, as formas da tela e a
 * justificativa do descarte de arquivo parado.
 */

/** Justificativa do descarte: de 5 a 500 caracteres (o banco confere o mesmo; teste de paridade com a migration 0219). */
export const JUSTIFICATIVA_MIN = 5;
export const JUSTIFICATIVA_MAX = 500;

export const descartarArquivoSchema = z.object({
  arquivoId: z.string().guid("Arquivo inválido."),
  justificativa: z
    .string()
    .trim()
    .min(JUSTIFICATIVA_MIN, `A justificativa precisa de pelo menos ${JUSTIFICATIVA_MIN} caracteres.`)
    .max(JUSTIFICATIVA_MAX, `A justificativa passa de ${JUSTIFICATIVA_MAX} caracteres.`),
});

export const ROTULO_TIPO: Record<SuperficieTipo, string> = {
  primitivo: "Terreno primitivo",
  projeto: "Projeto",
  executado: "Executado",
};

export const ROTULO_ESTADO: Record<SuperficieEstado, string> = {
  em_carga: "Em carga",
  publicada: "Publicada",
};

/** Andamento da carga de um arquivo, em linguagem simples. */
export const ROTULO_FASE: Record<SuperficieFase, string> = {
  blocos: "Enviando pontos",
  ladrilhos: "Pontos gravados, falta o relevo",
  completo: "Completo",
};

/** Superfície anulada vence o estado (o banco guarda as duas coisas separadas). */
export function rotuloEstado(estado: SuperficieEstado, anulada: boolean): string {
  return anulada ? "Anulada" : ROTULO_ESTADO[estado];
}

/**
 * Teto de pontos que vale quando o cliente não tem linha em `superficie_limite`.
 * O padrão mora na função `fn_superficie_limite` (migration 0216, interna: o aplicativo não a chama);
 * o teste de paridade confere esta cópia contra a migration.
 */
export const LIMITE_PADRAO = { pontosArquivo: 5_000_000, pontosCliente: 150_000_000 } as const;

/** Fuso UTM SIRGAS 2000 do SRID: 31984 vira "24 S", 31972 vira "18 N". Fora das faixas, nulo. */
export function fusoDoSrid(srid: number): string | null {
  const [sul, norte] = SUPERFICIE_SRID_FAIXAS;
  if (srid >= sul[0] && srid <= sul[1]) return `${srid - 31960} S`;
  if (srid >= norte[0] && srid <= norte[1]) return `${srid - 31954} N`;
  return null;
}

/** Percentual de `pontos` sobre o teto; teto inválido não divide. */
export function usoDoTeto(pontos: number, teto: number): number | null {
  return Number.isFinite(teto) && teto > 0 ? (pontos / teto) * 100 : null;
}

/** Tamanho com vírgula decimal (`formatBytes` do domínio usa ponto): "2,50 MB". */
export function bytesPtBr(bytes: number): string {
  if (bytes < 1024) return `${formatDecimal(bytes, 0)} B`;
  if (bytes < 1024 ** 2) return `${formatDecimal(bytes / 1024, 2)} KB`;
  if (bytes < 1024 ** 3) return `${formatDecimal(bytes / 1024 ** 2, 2)} MB`;
  return `${formatDecimal(bytes / 1024 ** 3, 2)} GB`;
}

export interface ArquivoLinha {
  id: string;
  nome: string;
  dtLevantamento: string | null;
  fase: SuperficieFase;
  pontosEsperados: number;
  pontosGravados: number;
  blocosGravados: number;
  /** Nome de quem abriu o arquivo; nulo quando o cadastro não devolve. */
  abertoPor: string | null;
  criadoEm: string;
  /** Instante em que o comando de carga avisou que conferiu o original no armazenamento (migration 0221). */
  objetoConferidoEm: string | null;
}

export interface SuperficieLinha {
  id: string;
  tipo: SuperficieTipo;
  nome: string;
  versao: number;
  estado: SuperficieEstado;
  anulada: boolean;
  /** Quando foi anulada, por quem (nome; nulo se o cadastro não devolve) e o motivo. Nulos na superfície que não está anulada. */
  anuladaEm: string | null;
  anuladaPor: string | null;
  anuladaMotivo: string | null;
  fuso: string | null;
  datumVertical: string;
  dtLevantamento: string | null;
  arquivosCompletos: number;
  arquivosEmCarga: number;
  pontosGravados: number;
  /** Bytes dos blocos desta superfície, de arquivos completos e em carga (`superficie_resumo`). Zero na anulada: a função de resumo não a lê. */
  bytesBlocos: number;
  arquivos: ArquivoLinha[];
}

export interface ClienteUso {
  /** Soma dos pontos esperados de todos os arquivos do cliente, de superfície anulada ou não (o que o teto conta). */
  pontosEsperados: number;
  pontosGravados: number;
  tetoCliente: number;
  tetoArquivo: number;
  /** Verdadeiro quando o cliente não tem linha de teto e vale o padrão. */
  padrao: boolean;
}

export interface PainelSuperficies {
  superficies: SuperficieLinha[];
  cliente: ClienteUso;
}
