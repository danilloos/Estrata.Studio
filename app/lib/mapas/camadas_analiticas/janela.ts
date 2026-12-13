/**
 * Resolução da janela temporal do /mapas (T-49, sobre o filtro do T-155).
 *
 * Por que existe: até 2026-09-13 o filtro temporal era **só client-side** — o
 * servidor buscava todo evento de todas as obras acessíveis e o filtro apenas
 * escondia no navegador. A `/code-audit` mediu 13 queries sem `.range()`/
 * `.limit()` e confirmou no cloud que `db_max_rows` é `null` (PostgREST sem
 * teto), então o payload RSC crescia linearmente com o histórico, sem erro e
 * sem truncamento — só ficando mais lento.
 *
 * Regra: o servidor **nunca** busca ilimitado. Toda janela resolvida tem
 * `inicio` e `fim`; o que o usuário controla é o recorte dentro do teto.
 *
 * Módulo PURO (sem I/O), compartilhado por `page.tsx` (resolve a searchParam),
 * `queries.ts` (aplica `gte`/`lt`) e o controle client (rótulo do botão).
 *
 * Datas são tratadas como string `yyyy-mm-dd` e a aritmética roda em UTC via
 * `Date.UTC` — nunca `new Date(iso)` sobre data-só, que desloca o dia em
 * fuso negativo (lição TZ já registrada no §Licoes e em `lib/bi/schema.ts`).
 */

import type { FiltroTemporal } from "./types";

/** Janela da primeira carga, quando a URL não pede nada. */
export const JANELA_PADRAO_DIAS = 90;

/** Teto absoluto: é o que o botão "Tudo" passa a significar. */
export const JANELA_MAXIMA_MESES = 24;

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

export interface JanelaResolvida {
  /** ISO `yyyy-mm-dd`, inclusive. Sempre presente. */
  inicio: string;
  /** ISO `yyyy-mm-dd`, inclusive. Sempre presente. */
  fim: string;
  /**
   * `true` quando o pedido do usuário foi recortado pelo teto de
   * `JANELA_MAXIMA_MESES`. A UI avisa — janela silenciosamente menor que a
   * pedida é a mesma classe de mentira que a auditoria flagrou no comentário
   * de `queries.ts`.
   */
  truncada: boolean;
}

/** `yyyy-mm-dd` → epoch UTC. Retorna `null` se não for data ISO válida. */
function diaParaUtc(dia: string): number | null {
  if (!ISO_DATE.test(dia)) return null;
  const [a, m, d] = dia.split("-").map(Number);
  const ms = Date.UTC(a, m - 1, d);
  const volta = utcParaDia(ms);
  // Rejeita data inexistente normalizada pelo Date (ex.: 2026-02-31 → 03-03).
  return volta === dia ? ms : null;
}

function utcParaDia(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

function somarDias(dia: string, dias: number): string {
  const ms = diaParaUtc(dia);
  if (ms === null) return dia;
  return utcParaDia(ms + dias * 86_400_000);
}

function somarMeses(dia: string, meses: number): string {
  const ms = diaParaUtc(dia);
  if (ms === null) return dia;
  const d = new Date(ms);
  return utcParaDia(
    Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + meses, d.getUTCDate())
  );
}

/** Aceita só `yyyy-mm-dd` real; qualquer outra coisa vira `null` (a searchParam
 *  é entrada não confiável — `?de=';drop` cai aqui, não na query). */
export function normalizarDia(valor: string | null | undefined): string | null {
  if (!valor) return null;
  return diaParaUtc(valor) === null ? null : valor;
}

/**
 * Converte o pedido do usuário (possivelmente vazio ou absurdo) na janela que
 * o servidor vai de fato consultar.
 *
 * - sem `fim` → hoje
 * - sem `inicio` → `fim` − {@link JANELA_PADRAO_DIAS}
 * - invertida (`inicio > fim`) → trata como só o dia `fim` (não devolve range
 *   vazio silencioso nem inverte por conta própria)
 * - mais larga que {@link JANELA_MAXIMA_MESES} → recorta e marca `truncada`
 */
export function resolverJanela(
  filtro: FiltroTemporal,
  hoje: string = utcParaDia(Date.now())
): JanelaResolvida {
  const fim = normalizarDia(filtro.fim) ?? hoje;
  const inicioPedido =
    normalizarDia(filtro.inicio) ?? somarDias(fim, -JANELA_PADRAO_DIAS);

  if (inicioPedido > fim) {
    return { inicio: fim, fim, truncada: false };
  }

  const pisoAbsoluto = somarMeses(fim, -JANELA_MAXIMA_MESES);
  if (inicioPedido < pisoAbsoluto) {
    return { inicio: pisoAbsoluto, fim, truncada: true };
  }

  return { inicio: inicioPedido, fim, truncada: false };
}

/**
 * Limite superior EXCLUSIVO para colunas `timestamptz` (`criado_em`, `ensaio.data`).
 *
 * `.lte("criado_em", "2026-09-13")` compara contra `2026-09-13 00:00:00` e
 * perderia o dia inteiro; o padrão do projeto (`lib/bi/queries.ts`) é
 * `gte`/`lt` com o dia seguinte.
 */
export function fimExclusivo(janela: JanelaResolvida): string {
  return somarDias(janela.fim, 1);
}
