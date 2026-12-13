/**
 * Só o deploy de produção da instalação fala com serviços externos de
 * observabilidade (Sentry). `NODE_ENV=production` sozinho não basta: um
 * `next build && next start` local também o tem, e com o DSN do `.env.local`
 * mandaria eventos ao projeto Sentry real. O gatilho é a variável explícita
 * `MONITORAMENTO_ATIVO=1` (ou `true`; `0`/`false` desliga). `RENDER=true`, que a
 * hospedagem do mantenedor já define, segue aceito como sinônimo quando
 * `MONITORAMENTO_ATIVO` não está definida. Só vale no servidor — no browser `process.env.RENDER`
 * não existe; lá o DSN chega por `window.__SENTRY_DSN__`, injetado pelo
 * layout só quando esta função devolve `true`.
 */
export function emDeployProducao(): boolean {
  if (process.env.NODE_ENV !== "production") return false;
  const explicito = process.env.MONITORAMENTO_ATIVO?.trim().toLowerCase();
  if (explicito) return explicito === "1" || explicito === "true";
  return process.env.RENDER === "true";
}
