/**
 * Volume do lote por obra (T-250 4a-b, DECISÃO-80). Puro.
 * Lote antigo (com obra): a quantidade dele. Lote da usina (sem obra): só a soma das
 * saídas não canceladas com destino = a obra consultada (as saídas já chegam filtradas).
 */
export interface LoteComVolume {
  id: string;
  obra_id: string | null;
  quantidade_usinada_t: number | string | null;
}

export function somarSaidasPorLote(saidas: readonly { lote_id: string; peso_t: number | string }[]): Map<string, number> {
  const soma = new Map<string, number>();
  for (const s of saidas) soma.set(s.lote_id, (soma.get(s.lote_id) ?? 0) + Number(s.peso_t));
  return soma;
}

export function volumePorObra<T extends LoteComVolume>(lotes: readonly T[], somaNaObra: ReadonlyMap<string, number>): T[] {
  return lotes.map((l) => (l.obra_id === null ? { ...l, quantidade_usinada_t: somaNaObra.get(l.id) ?? 0 } : l));
}
