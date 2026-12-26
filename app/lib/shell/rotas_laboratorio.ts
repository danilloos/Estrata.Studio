/**
 * Laboratório (0227, M3): rotas de `(operacao)` que o usuário só-laboratório abre. O layout decide num lugar só;
 * o dado continua protegido pelo banco (RLS), isto só evita tela vazia ou de outro papel.
 */

const dentro = (rota: string, base: string): boolean => rota === base || rota.startsWith(`${base}/`);

/** Telas de ficha: o único lugar onde o laboratório escreve. */
export function rotaDeFichas(pathname: string): boolean {
  return dentro(pathname, "/fichas");
}

/**
 * Concreto moldado: a lista (`/concreto`) e a página de uma moldagem (`/concreto/<id>`). O laboratório lê a moldagem e liga o
 * cilindro à ficha dele; não cadastra (o banco recusa) e não tem outra tela de concreto. A etiqueta fica fora de `(operacao)`.
 */
export function rotaDeConcreto(pathname: string): boolean {
  return /^\/concreto(\/[^/]+)?\/?$/.test(pathname);
}

/** Fichas, concreto moldado (só lista e moldagem) e perfil. Qualquer outra rota de `(operacao)` volta para `/fichas`. */
export function rotaPermitidaAoLaboratorio(pathname: string): boolean {
  return rotaDeFichas(pathname) || rotaDeConcreto(pathname) || dentro(pathname, "/perfil");
}
