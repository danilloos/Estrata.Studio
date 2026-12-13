/**
 * Ordem dos acessos por km (T-282): km inicial, depois km final, depois nome; sem km vai para o fim.
 * O texto "100,00–110,00" viria antes de "74,60–80,00"; aqui a comparação é numérica. Função pura.
 */
export interface ComKm {
  nome: string;
  km_inicial: number | null;
  km_final: number | null;
}

const NUM = (v: number | null): number => (v === null || Number.isNaN(v) ? Infinity : v);

export function compararPorKm(a: ComKm, b: ComKm): number {
  const ini = NUM(a.km_inicial) - NUM(b.km_inicial);
  if (ini !== 0 && !Number.isNaN(ini)) return ini;
  const fim = NUM(a.km_final) - NUM(b.km_final);
  if (fim !== 0 && !Number.isNaN(fim)) return fim;
  return a.nome.localeCompare(b.nome, "pt-BR", { numeric: true });
}

export function ordenarPorKm<T extends ComKm>(itens: readonly T[]): T[] {
  return [...itens].sort(compararPorKm);
}
