/**
 * PDF da ficha emitido antes da validação (0228): textos da faixa e do histórico, e quem precisa da marca.
 * Cálculo puro; a gravação do registro está em `queries.ts` (`registrarEmissaoFicha`) e a decisão de quem emite,
 * em `lib/auth.ts` (`exportacoesDaFicha`).
 */
import { FICHA_STATUS_LABEL, type FichaStatus } from "./status";
import { AUTOR_DECISAO_NEUTRO, dataHoraDaDecisao } from "./decisao";

export const MARCA_NAO_VALIDADO = "NÃO VALIDADO";
export const BOTAO_PDF_NAO_VALIDADO = "Exportar PDF (não validado)";
export const EVENTO_EMISSAO = "PDF não validado emitido";

/** Uma linha de `ficha_emissao`, como a tela a recebe. `emitido_por` (id) nunca vai para a tela. */
export interface FichaEmissaoRow {
  id: string;
  ficha_status: string;
  ficha_versao: number;
  emitido_por: string;
  /** Nome só quando quem lê pode ver o usuário; senão nulo (a tela mostra o rótulo neutro). */
  emitido_por_nome: string | null;
  emitido_em: string;
}

/** Dados da faixa e da marca do PDF não validado. */
export interface MarcaNaoValidado {
  situacao: string;
  emitidoPor: string;
  emitidoEm: string;
}

/** Todo status diferente de `validado` sai com marca (inclui reprovado, repetido e descartado). */
export function fichaPrecisaDeMarca(status: string): boolean {
  return status !== "validado";
}

/** Nome para a faixa ou o histórico: o nome cadastrado, ou o rótulo neutro (nunca e-mail nem id). */
export function nomeOuNeutro(nome: string | null | undefined): string {
  return nome?.trim() || AUTOR_DECISAO_NEUTRO;
}

export function autorDaEmissao(e: Pick<FichaEmissaoRow, "emitido_por_nome">): string {
  return nomeOuNeutro(e.emitido_por_nome);
}

export function montarMarcaNaoValidado(
  status: FichaStatus,
  nome: string | null | undefined,
  quando: Date
): MarcaNaoValidado {
  return {
    situacao: FICHA_STATUS_LABEL[status],
    emitidoPor: nomeOuNeutro(nome),
    emitidoEm: dataHoraDaDecisao(quando.toISOString()),
  };
}

/** Texto da faixa no alto de cada página. */
export function textoDaFaixa(m: MarcaNaoValidado): string {
  return `${MARCA_NAO_VALIDADO} · Situação: ${m.situacao} · Emitido por ${m.emitidoPor} em ${m.emitidoEm}`;
}
