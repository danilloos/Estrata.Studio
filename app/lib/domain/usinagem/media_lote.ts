/**
 * Critério pela MÉDIA no lote de usinagem (T-227 S4, CONTRACT DECISÃO-64).
 *
 * Puro: recebe o desvio já calculado de cada ficha (teor `tl_delta_projeto`,
 * espessura `espessura_desvio_pct`) e a tolerância da média.
 *  - entram fichas `validado` ou `reprovado` com valor; o resto fica fora;
 *  - mais de 10: as 10 mais recentes por data de coleta;
 *  - menos de 4: "não avaliado" (neutro);
 *  - média dos desvios com sinal; aprovado quando |média| ≤ tolerância.
 */

import { formatDecimal } from "../format";
import type { CalcResultado } from "../types";

export const MEDIA_LOTE_MIN_FICHAS = 4;
export const MEDIA_LOTE_MAX_FICHAS = 10;
/** Status de ficha que entram na média (DECISÃO-64). */
export const MEDIA_LOTE_STATUS_ELEGIVEIS: readonly string[] = ["validado", "reprovado"];

export interface FichaMediaLote {
  fichaId: string;
  codigo: string;
  /** ISO (data ou data-hora) da coleta; ordena das mais recentes para as mais antigas. */
  dataColeta: string;
  status: string;
  /** Desvio da própria ficha (com sinal); null = ficha sem resultado. */
  desvio: number | null;
}

export type StatusMediaLote = "nao_avaliado" | "aprovado" | "reprovado";

/** Situação do laboratório do lote em uma palavra (quem não vê relatórios, como o fiscal da usina, só vê esta). */
export type SituacaoLaboratorio = "aprovado" | "reprovado" | "aguardando";

export const SITUACAO_LABORATORIO_LABEL: Record<SituacaoLaboratorio, string> = {
  aprovado: "Aprovado",
  reprovado: "Reprovado",
  aguardando: "Aguardando laboratório",
};

/**
 * Junta os critérios da média do lote (teor FE20 e espessura FE22): qualquer um reprovado reprova o lote;
 * todos aprovados aprovam; falta avaliar algum (e nenhum reprovou) = aguardando laboratório.
 */
export function situacaoDosCriterios(criterios: readonly StatusMediaLote[]): SituacaoLaboratorio {
  if (criterios.includes("reprovado")) return "reprovado";
  if (criterios.length > 0 && criterios.every((c) => c === "aprovado")) return "aprovado";
  return "aguardando";
}

export interface CriterioMediaLoteInput {
  fichas: readonly FichaMediaLote[];
  /** Tolerância da média (valor absoluto, mesma unidade do desvio). */
  tolerancia: number;
  unidade: "p.p." | "%";
  norma?: string;
}

export interface CriterioMediaLoteResultado {
  status: StatusMediaLote;
  n: number;
  /** null quando não avaliado. */
  media: number | null;
  fichasUsadas: FichaMediaLote[];
  /** Unidade do desvio (p.p. no teor, % na espessura). */
  unidade: "p.p." | "%";
  detalhe: string;
  calc: CalcResultado;
}

export function criterioMediaLote({
  fichas,
  tolerancia,
  unidade,
  norma,
}: CriterioMediaLoteInput): CriterioMediaLoteResultado {
  const usadas = fichas
    .filter((f) => MEDIA_LOTE_STATUS_ELEGIVEIS.includes(f.status) && f.desvio != null && Number.isFinite(f.desvio))
    .slice()
    // Desempate por fichaId: mesma data de coleta não pode mudar quais 10 entram.
    .sort((a, b) => b.dataColeta.localeCompare(a.dataColeta) || a.fichaId.localeCompare(b.fichaId))
    .slice(0, MEDIA_LOTE_MAX_FICHAS);

  const n = usadas.length;
  const tolFmt = `${formatDecimal(tolerancia)} ${unidade}`;
  const formula = `|Média dos desvios| ≤ ${tolFmt} (mín. ${MEDIA_LOTE_MIN_FICHAS}, máx. ${MEDIA_LOTE_MAX_FICHAS} fichas)`;

  if (n < MEDIA_LOTE_MIN_FICHAS) {
    return {
      status: "nao_avaliado",
      n,
      media: null,
      fichasUsadas: usadas,
      unidade,
      detalhe: `${n} de ${MEDIA_LOTE_MIN_FICHAS} — média não avaliada`,
      calc: {
        value: "—",
        formula,
        vars: [
          { label: "Fichas na média", value: String(n) },
          { label: "Mínimo de fichas", value: String(MEDIA_LOTE_MIN_FICHAS) },
        ],
        norm: norma,
      },
    };
  }

  const media = usadas.reduce((s, f) => s + (f.desvio as number), 0) / n;
  const aprovado = Math.abs(media) <= tolerancia + 1e-9;
  const mediaFmt = `${formatDecimal(media)} ${unidade}`;

  return {
    status: aprovado ? "aprovado" : "reprovado",
    n,
    media,
    fichasUsadas: usadas,
    unidade,
    detalhe: `${aprovado ? "Dentro" : "Fora"} do critério: |${mediaFmt}| ${aprovado ? "≤" : ">"} ${tolFmt}`,
    calc: {
      value: mediaFmt,
      formula,
      vars: [
        { label: "Fichas na média", value: String(n) },
        { label: "Média dos desvios", value: mediaFmt },
        { label: "Tolerância da média", value: tolFmt },
      ],
      norm: norma,
    },
  };
}
