import { formatKm } from "@/lib/domain/format";
import { FAIXA_ROTULO, SENTIDO_ROTULO } from "./reserva";

/**
 * Envio de testemunhos ao laboratório (migration 0244): regras puras, sem banco e sem tela.
 *
 * O testemunho vai inteiro, com todas as camadas, em uma caixa. Os limites são os do banco (paridade em
 * `lib/__tests__/auth_testemunho_envio.test.ts`).
 */

export const TRANSPORTADO_POR_MAX = 120;
export const OBSERVACAO_MAX = 500;
export const MOTIVO_ENVIO_MAX = 500;
export const MAX_TESTEMUNHOS = 200;
export const MAX_CAIXAS = 50;

/** "Caixa 12" → 12. Texto anterior à 0244, sem número: null. */
export function numeroDaCaixa(caixa: string): number | null {
  const m = /^Caixa (\d+)$/.exec(caixa);
  return m ? Number(m[1]) : null;
}

/** Agrupa por caixa, na ordem do número (caixa sem número por último); dentro da caixa, pelo código. */
export function agruparPorCaixa<T extends { codigo: string; caixa: string }>(itens: readonly T[]): { caixa: string; itens: T[] }[] {
  const porCaixa = new Map<string, T[]>();
  for (const i of itens) porCaixa.set(i.caixa, [...(porCaixa.get(i.caixa) ?? []), i]);
  const ordem = (c: string) => numeroDaCaixa(c) ?? Number.MAX_SAFE_INTEGER;
  return [...porCaixa.entries()]
    .sort(([a], [b]) => ordem(a) - ordem(b) || a.localeCompare(b))
    .map(([caixa, lista]) => ({ caixa, itens: lista.sort((a, b) => a.codigo.localeCompare(b.codigo)) }));
}

/** Letras das camadas em ordem: "A", "A e B", "A, B e C". */
export function listaDeLetras(letras: readonly string[]): string {
  return new Intl.ListFormat("pt-BR").format([...letras].sort());
}

export function localDoTestemunho(t: { rodovia: string | null; km: number | null; sentido: string | null; faixa: string | null }): string {
  const partes = [
    t.rodovia,
    t.km === null ? null : `km ${formatKm(t.km)}`,
    t.sentido && (SENTIDO_ROTULO[t.sentido] ?? t.sentido).toLowerCase(),
    t.faixa && (FAIXA_ROTULO[t.faixa] ?? t.faixa).toLowerCase(),
  ].filter(Boolean);
  return partes.length > 0 ? partes.join(", ") : "Local não informado";
}

/** Por que o testemunho não pode ir ao laboratório; null = pode. O banco confere de novo. */
export function motivoSemEnviar(t: { extraidoEm: string | null; letras: readonly string[] }): string | null {
  if (!t.extraidoEm) return "Ainda não extraído. Marque como extraído para enviar.";
  if (t.letras.length === 0) return "Sem camada cadastrada. Cadastre as camadas para enviar.";
  return null;
}

/** "1 testemunho", "3 testemunhos". */
export function contar(n: number, um: string, varios: string): string {
  return `${n} ${n === 1 ? um : varios}`;
}
