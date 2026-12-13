"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";

/**
 * T-64 — patch pontual da URL (filtros + paginação), shareable/SSR-friendly.
 * Mesma estratégia de `AplicacaoToolbar.pushFilters` (T-28), extraída aqui
 * porque agora tem 3 consumidores (lotes/ensaios/nfe) além de aplicações.
 *
 * `null`/`undefined`/`""` remove a chave; qualquer outro valor grava.
 *
 * `opts.scroll` (T-165 f3): default `true`, comportamento de sempre — trocar
 * filtro volta ao topo. `false` para quando o patch só abre/fecha um painel
 * flutuante: rolar para o topo faria o usuário perder a posição na lista.
 */
export function usePatchSearchParams() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  return function patchSearchParams(
    patch: Record<string, string | null | undefined>,
    opts: { scroll?: boolean } = {}
  ): void {
    const params = new URLSearchParams(searchParams.toString());
    for (const [key, value] of Object.entries(patch)) {
      if (value === null || value === undefined || value === "") {
        params.delete(key);
      } else {
        params.set(key, value);
      }
    }
    const qs = params.toString();
    const url = qs ? `${pathname}?${qs}` : pathname;
    // Só passa a opção quando alguém pede para não rolar: os consumidores de
    // filtro seguem com a chamada idêntica à de antes do T-165.
    if (opts.scroll === false) router.push(url, { scroll: false });
    else router.push(url);
  };
}
