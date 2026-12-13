import { redirect } from "next/navigation";

/**
 * Página raiz — redirect defensivo para /home.
 *
 * **T-40.B (2026-08-03):** antes era a "swatch page" com tokens + componentes
 * primitivos, acessível sem login (era o comportamento de T-01..T-07). O
 * middleware agora redireciona `/` baseado em auth state (logado→/home,
 * deslogado→/login). Este redirect server-side é defesa em depth: se o
 * matcher falhar ou acontecer bypass, caímos em /home que exige sessão.
 *
 * Swatch page preservada em `/dev/swatch` para validação visual de devs.
 */
export default function RootPage() {
  redirect("/home");
}
