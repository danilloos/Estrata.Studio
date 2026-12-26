/**
 * Laboratório (0227, M3): rotas de `(operacao)` que o usuário só-laboratório abre. O layout decide num lugar só;
 * o dado continua protegido pelo banco (RLS), isto só evita tela vazia ou de outro papel.
 */

const dentro = (rota: string, base: string): boolean => rota === base || rota.startsWith(`${base}/`);

/** Telas de ficha: o único lugar onde o laboratório escreve. */
export function rotaDeFichas(pathname: string): boolean {
  return dentro(pathname, "/fichas");
}

/** Fichas e perfil. Qualquer outra rota de `(operacao)` volta para `/fichas`. */
export function rotaPermitidaAoLaboratorio(pathname: string): boolean {
  return rotaDeFichas(pathname) || dentro(pathname, "/perfil");
}
