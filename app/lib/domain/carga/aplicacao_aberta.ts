/**
 * Aplicação por descarga ainda aberta (DECISÃO-223, fatia 4). Cálculo puro: o "agora" sempre vem por parâmetro.
 *
 * - Esquecida: aberta há MAIS de 12 horas. Só aviso (apontador na tela de descarga; gestor na lista de pendências, no dia
 *   seguinte). Nada fecha sozinho: a aplicação esquecida continua aceitando o fechamento com a área. O banco não usa o
 *   número 12 (não há regra de tempo no SQL), por isso não há teste de paridade para ele.
 * - Somar: a descarga entra na aplicação aberta do MESMO dia (qualquer apontador da obra) ou de outro dia do MESMO mês
 *   (= mesmo período de medição, que é mensal) aberta por quem registra. Espelha `fn_descarga_aplicacao` e
 *   `fn_descarga_gravar` da migration 0200; `aplicacao_aberta.test.ts` trava as duas pontas.
 */
import { hojeLocal } from "@/lib/domain/format";

export const APLICACAO_ESQUECIDA_HORAS = 12;

const MS_HORA = 3_600_000;

function milissegundos(v: Date | string): number {
  return (v instanceof Date ? v : new Date(v)).getTime();
}

/** Horas completas desde a abertura (nunca negativo; data inválida = 0). */
export function horasAbertas(abertaEm: Date | string, agora: Date | string): number {
  const dif = milissegundos(agora) - milissegundos(abertaEm);
  return Number.isFinite(dif) && dif > 0 ? Math.floor(dif / MS_HORA) : 0;
}

/** Aberta há MAIS de 12 horas (exatamente 12 h ainda não). Data inválida nunca avisa. */
export function aplicacaoEsquecida(abertaEm: Date | string, agora: Date | string): boolean {
  const dif = milissegundos(agora) - milissegundos(abertaEm);
  return Number.isFinite(dif) && dif > APLICACAO_ESQUECIDA_HORAS * MS_HORA;
}

/** Para o gestor: esquecida E já virou o dia (Brasília) desde a abertura ("no dia seguinte"). */
export function aplicacaoEsquecidaParaGestor(abertaEm: Date | string, agora: Date | string): boolean {
  if (!aplicacaoEsquecida(abertaEm, agora)) return false;
  return hojeLocal(new Date(milissegundos(agora))) > hojeLocal(new Date(milissegundos(abertaEm)));
}

export interface AplicacaoSomavelRef {
  /** yyyy-mm-dd da abertura (`data_aplicacao`); ausente = do dia. */
  data?: string;
  criadoPor?: string | null;
}

/** A descarga de `hoje` pode entrar nesta aplicação aberta? (mesma regra do banco) */
export function podeSomarNaAplicacao(a: AplicacaoSomavelRef, ctx: { hoje: string; usuarioId?: string | null }): boolean {
  if (a.data === undefined || a.data === ctx.hoje) return true;
  if (!ctx.usuarioId || a.criadoPor !== ctx.usuarioId) return false;
  return a.data.slice(0, 7) === ctx.hoje.slice(0, 7);
}

/** Divide as abertas entre as que o apontador soma e as que só pode fechar (outro mês, ou de outro apontador em outro dia). */
export function separarAbertas<T extends AplicacaoSomavelRef>(
  abertas: readonly T[],
  ctx: { hoje: string; usuarioId?: string | null },
): { somaveis: T[]; outras: T[] } {
  const somaveis: T[] = [];
  const outras: T[] = [];
  for (const a of abertas) (podeSomarNaAplicacao(a, ctx) ? somaveis : outras).push(a);
  return { somaveis, outras };
}
