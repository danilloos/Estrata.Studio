/** Faixa aceita da densidade a 20 °C, em kg/m³: a mesma que o banco confere (migration 0253). */
export const DENSIDADE_MIN = 900;
export const DENSIDADE_MAX = 1100;

/**
 * Densidade a 20 °C em kg/m³, com 1 casa. O certificado traz o valor em kg/m³ (1.010) ou em g/cm³ (1,010):
 * abaixo de 2 só pode ser g/cm³. Fora da faixa devolve nulo.
 */
export function densidadeKgm3(n: number): number | null {
  const kgm3 = Math.round((n < 2 ? n * 1000 : n) * 10) / 10;
  return kgm3 >= DENSIDADE_MIN && kgm3 <= DENSIDADE_MAX ? kgm3 : null;
}
