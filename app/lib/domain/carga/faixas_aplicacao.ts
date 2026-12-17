/**
 * Faixas da aplicação por descarga (fatia 3). Cálculo puro.
 *
 * - Uma aplicação cobre uma ou várias faixas (passada larga = uma aplicação com 2 faixas; duas faixas em paralelo =
 *   duas aplicações). A área NÃO é dividida por faixa: a lista só diz onde a aplicação passou.
 * - Candidata a receber a descarga: a aberta cuja lista contém a faixa da descarga. Aplicação antiga (lista vazia ou
 *   ausente) continua candidata em qualquer faixa, porque nasceu antes da regra.
 * - Sobreposição: outro apontador com aplicação aberta no mesmo trecho e camada e com faixa em comum. Só aviso na tela;
 *   o banco recusa apenas duas abertas DO MESMO apontador que se cruzam (gatilho da migration 0202).
 */
import { TRECHO_FAIXAS, type TrechoFaixa } from "@/lib/trecho/status";

export interface AplicacaoComFaixas {
  faixas?: readonly string[];
}

/** Há ao menos uma faixa nas duas listas? */
export function faixasCruzam(a: readonly string[], b: readonly string[]): boolean {
  return a.some((f) => b.includes(f));
}

/** Faixas escolhidas + a da descarga, sem repetir, na ordem da lista oficial; valor fora da lista cai fora. */
export function unirFaixas(escolhidas: readonly string[], faixaDaDescarga: string): TrechoFaixa[] {
  const todas = new Set([...escolhidas, faixaDaDescarga]);
  return TRECHO_FAIXAS.filter((f) => todas.has(f)) as TrechoFaixa[];
}

/** As abertas que podem receber uma descarga desta faixa (lista vazia = aplicação antiga, vale para qualquer faixa). */
export function candidatasPorFaixa<T extends AplicacaoComFaixas>(abertas: readonly T[], faixa: string): T[] {
  return abertas.filter((a) => !a.faixas || a.faixas.length === 0 || a.faixas.includes(faixa));
}

/** As faixas que a lista `faixas` tem em comum com alguma das aplicações (sem repetir, na ordem da lista oficial). */
export function faixasEmComum(aplicacoes: readonly AplicacaoComFaixas[], faixas: readonly string[]): string[] {
  return TRECHO_FAIXAS.filter((f) => faixas.includes(f) && aplicacoes.some((a) => a.faixas?.includes(f)));
}

export interface AplicacaoParaAviso extends AplicacaoComFaixas {
  criadoPor?: string | null;
  trechoId: string;
  camada?: string | null;
}

/**
 * Abertas de OUTRO apontador, no mesmo trecho, com faixa em comum. `camada` ausente no contexto = ainda não escolhida
 * (a tela de descarga não pede camada): não filtra, avisa por precaução.
 */
export function avisosSobreposicao<T extends AplicacaoParaAviso>(
  abertas: readonly T[],
  ctx: { usuarioId?: string | null; trechoId: string; faixas: readonly string[]; camada?: string | null },
): T[] {
  return abertas.filter(
    (a) =>
      a.criadoPor !== ctx.usuarioId &&
      a.trechoId === ctx.trechoId &&
      (ctx.camada === undefined || (a.camada ?? null) === (ctx.camada ?? null)) &&
      faixasCruzam(a.faixas ?? [], ctx.faixas),
  );
}
