/**
 * Erros do servidor no painel do Faundr, ao lado do Sentry (T-253).
 * O DSN vem de `FAUNDR_DSN` (nunca do código); sem a variável o recurso fica
 * desligado. Só o servidor envia (`@faundr/errors` no `instrumentation.ts`); o
 * snippet do navegador foi tirado na revisão (script de terceiro com o nonce
 * da CSP, sem SRI, bloqueando o <head>).
 * Desligado até a auditoria LGPD registrar o Faundr como operador:
 * só liga com FAUNDR_ERRORS=1 no deploy de produção.
 */

/** DSN do Faundr configurado no ambiente, ou `null` quando não há. */
export function faundrDsn(env: NodeJS.ProcessEnv): string | null {
  const dsn = env.FAUNDR_DSN?.trim();
  return dsn ? dsn : null;
}

/** Liga o envio ao Faundr? Produção + opt-in explícito (LGPD) + DSN configurado. */
export function faundrLigado(env: NodeJS.ProcessEnv, producao: boolean): boolean {
  return producao && env.FAUNDR_ERRORS === "1" && faundrDsn(env) !== null;
}
