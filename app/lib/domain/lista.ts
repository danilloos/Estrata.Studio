/**
 * Pertença a uma lista de valores (T-217 achado 11).
 *
 * Substitui o corpo repetido de ~25 guardas `isXxx(v): v is Xxx` que faziam
 * `LISTA.includes(v as Xxx)`. Cada módulo continua dono da sua constante e do
 * nome exportado do guarda; só o corpo passa a viver aqui.
 */
export function isOneOf<T extends string>(lista: readonly T[], valor: string): valor is T {
  return (lista as readonly string[]).includes(valor);
}
