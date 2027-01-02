import { formatDate } from "@/lib/domain/format";
import type { StatusBadgeStatus } from "@/lib/domain/types";
import type { Formato, Parametro, Pista, ReferenciaKm, Sentido, Situacao } from "@/lib/pavimento/monitoracao/schema";

/** Textos das telas de monitoração do pavimento. Tela escrita em português simples, sem sigla solta. */

export const ROTULO_PARAMETRO: Record<Parametro, string> = {
  IRI: "Irregularidade longitudinal (IRI)",
  ATR: "Afundamento na trilha de roda (ATR)",
  D0: "Deflexão máxima (D0)",
  TRINCAS: "Trincamento",
  BURACOS: "Buracos",
  IFI: "Índice de atrito internacional (IFI)",
  ICP: "Índice de condição do pavimento (ICP)",
  DESNIVEL: "Desnível",
};

export const ROTULO_SENTIDO: Record<Sentido, string> = { crescente: "Crescente", decrescente: "Decrescente" };
export const ROTULO_PISTA: Record<Pista, string> = { principal: "Principal", marginal: "Marginal" };

export const ROTULO_FORMATO: Record<Formato, string> = {
  iri: "Planilha de IRI",
  atr: "Planilha de ATR",
  fwd: "Planilha de FWD",
  padrao: "Planilha padrão",
};

export const ROTULO_REFERENCIA: Record<ReferenciaKm, string> = {
  SNV: "SNV (quilometragem do Sistema Nacional de Viação)",
  PER: "PER (quilometragem do Programa de Exploração da Rodovia)",
};

/** Situação sempre com palavra: o StatusBadge desenha a amostra, a palavra vem do rótulo. */
export const SITUACAO_BADGE: Record<Situacao, { status: StatusBadgeStatus; label: string }> = {
  atende: { status: "conforme", label: "Atende" },
  em_risco: { status: "atencao", label: "Em risco" },
  nao_atende: { status: "nao-conforme", label: "Não atende" },
  sem_leitura: { status: "rascunho", label: "Sem leitura" },
  sem_limite: { status: "planejada", label: "Sem limite" },
};

/** Período da campanha em palavras; as duas datas são opcionais. */
export function rotuloPeriodo(ini: string | null, fim: string | null): string {
  const i = formatDate(ini);
  const f = formatDate(fim);
  if (i && f) return `${i} a ${f}`;
  if (i) return `A partir de ${i}`;
  if (f) return `Até ${f}`;
  return "Não informado";
}
