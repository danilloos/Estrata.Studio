/**
 * Placa de caminhão (T-250 fatia 2). Cálculo puro, sem import de outro módulo.
 * Aceita o formato antigo (AAA0000) e o Mercosul (AAA0A00). A forma
 * guardada no banco é a normalizada: maiúsculas, sem hífen nem espaço.
 * Espelhada no CHECK de `caminhao.placa` (migration 0130).
 */

/** Vale para a placa JÁ normalizada. */
export const PLACA_REGEX = /^[A-Z]{3}\d[A-Z0-9]\d{2}$/;

export const PLACA_MENSAGEM = "Placa inválida (ex.: ABC1234 ou ABC1D23)";

export function normalizarPlaca(valor: string | null | undefined): string {
  return (valor ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");
}

export function placaValida(valor: string | null | undefined): boolean {
  return PLACA_REGEX.test(normalizarPlaca(valor));
}

/** Exibição: formato antigo com hífen (ABC-1234); Mercosul sem (ABC1D23). */
export function formatarPlaca(valor: string | null | undefined): string {
  const p = normalizarPlaca(valor);
  return /^[A-Z]{3}\d{4}$/.test(p) ? `${p.slice(0, 3)}-${p.slice(3)}` : p;
}
