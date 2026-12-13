/**
 * Número de build (2026-08-20) — contador automático, sem gate humano.
 *
 * Carimbado no `Dockerfile.prod` a cada `docker build` do Render (UTC,
 * `AAAAMMDD.HHmm`) — cada deploy gera um valor novo, monotonicamente
 * crescente, sem depender de contador externo nem de env var do serviço
 * (ver comentário no Dockerfile.prod pra por que isso evita o problema de
 * "NEXT_PUBLIC_* ausente em build time no Render").
 *
 * Em dev local a var nunca é setada — cai em "dev".
 */
export function getBuildNumber(): string {
  return process.env.NEXT_PUBLIC_BUILD_NUMBER ?? "dev";
}
