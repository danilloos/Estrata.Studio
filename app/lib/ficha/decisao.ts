/**
 * Histórico de decisões da ficha (0182_ficha_decisao): um evento por mudança de status, gravado pelo banco.
 * Aqui ficam os tipos e os textos da tela; a consulta está em `queries.ts` (`listDecisoesByFichaId`).
 */
import { FUSO_PADRAO } from "@/lib/domain/format";
import { FICHA_STATUS_LABEL, isFichaStatus } from "./status";

/** Quem originou o evento: `usuario` (auth.uid() presente) ou `sistema` (conexão do dono do banco). Paridade com a 0182. */
export const FICHA_DECISAO_ORIGENS = ["usuario", "sistema"] as const;
export type FichaDecisaoOrigem = (typeof FICHA_DECISAO_ORIGENS)[number];

export interface FichaDecisaoRow {
  id: string;
  de_status: string;
  para_status: string;
  /** Justificativa que o mesmo UPDATE gravou em `motivo_reprovacao`; nula quando a transição não trouxe uma nova. */
  justificativa: string | null;
  /** Id do autor. Nunca vai para a tela. */
  feito_por: string | null;
  /** Nome do autor, só quando quem lê pode ver o usuário; senão nulo (a tela mostra rótulo neutro). */
  feito_por_nome: string | null;
  origem: FichaDecisaoOrigem;
  feito_em: string;
}

export const AUTOR_DECISAO_NEUTRO = "Usuário da obra";
export const AUTOR_DECISAO_SISTEMA = "Sistema";

/** Quem decidiu, para a tela. Sem nome visível: rótulo neutro (nunca id nem e-mail). */
export function autorDaDecisao(d: Pick<FichaDecisaoRow, "origem" | "feito_por" | "feito_por_nome">): string {
  if (d.origem === "sistema") return AUTOR_DECISAO_SISTEMA;
  return d.feito_por_nome || AUTOR_DECISAO_NEUTRO;
}

/** Rótulo da situação (constante de status da ficha); valor desconhecido volta como está. */
export function rotuloDaSituacao(status: string): string {
  return isFichaStatus(status) ? FICHA_STATUS_LABEL[status] : status;
}

/** "dd/mm/aaaa hh:mm" em horário de Brasília. Inválido volta como está. */
export function dataHoraDaDecisao(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("pt-BR", {
      timeZone: FUSO_PADRAO,
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    })
      .formatToParts(d)
      .map((x) => [x.type, x.value]),
  );
  return `${p.day}/${p.month}/${p.year} ${p.hour}:${p.minute}`;
}

/** Estado vazio honesto: diz desde quando o registro existe; sem data conhecida, não inventa uma. */
export function mensagemSemDecisoes(desde: string | null): string {
  if (!desde) return "Nenhuma decisão registrada ainda.";
  return `Nenhuma decisão registrada desde ${dataHoraDaDecisao(desde).slice(0, 10)}.`;
}
