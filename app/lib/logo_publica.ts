import "server-only";
import { APP_URL } from "@/lib/app-url";

const PREFIXO_PUBLICO = "/api/arquivos/publico/";

/**
 * `tenant.logo_url` vem do banco: só vale o caminho da rota pública do próprio app (relativo ou
 * absoluto na origem de `APP_URL`). Devolve bucket e caminho para ler pelo armazenamento, sem
 * requisição de rede (D-01). Qualquer outro endereço (host de terceiros, IP interno) dá `null`.
 */
export function alvoDoLogo(logoUrl: string): { bucket: string; path: string } | null {
  let pathname: string;
  if (logoUrl.startsWith("/") && !logoUrl.startsWith("//")) {
    pathname = logoUrl.split(/[?#]/)[0];
  } else {
    const u = new URL(logoUrl);
    if (!APP_URL || u.origin !== new URL(APP_URL).origin) return null;
    pathname = u.pathname;
  }
  if (!pathname.startsWith(PREFIXO_PUBLICO)) return null;
  const [bucket, ...resto] = pathname.slice(PREFIXO_PUBLICO.length).split("/").map(decodeURIComponent);
  if (!bucket || resto.length === 0) return null;
  return { bucket, path: resto.join("/") };
}
