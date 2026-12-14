/**
 * Primeiro dia do mês seguinte a `anoMes` ("YYYY-MM"), em "YYYY-MM-DD".
 * Serve de limite superior exclusivo (`.lt`) em filtros por mês: nunca monta dia 29/30/31,
 * que o banco rejeita em mês curto. Aritmética de inteiros, sem `Date` (sem deriva de fuso).
 */
export function inicioMesSeguinte(anoMes: string): string {
  const ano = Number(anoMes.slice(0, 4));
  const mes = Number(anoMes.slice(5, 7));
  const proxAno = mes === 12 ? ano + 1 : ano;
  const proxMes = mes === 12 ? 1 : mes + 1;
  return `${String(proxAno).padStart(4, "0")}-${String(proxMes).padStart(2, "0")}-01`;
}
