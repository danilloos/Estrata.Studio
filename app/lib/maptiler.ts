/**
 * Resolução da API key do MapTiler (T-149 — mapa funcionava local, quebrado
 * em produção).
 *
 * **Causa-raiz:** os 6 componentes de mapa liam `process.env.
 * NEXT_PUBLIC_MAPTILER_KEY` em ESCOPO DE MÓDULO (`const MAPTILER_KEY =
 * process.env...`), inlinado pelo Next no bundle em BUILD TIME. O docker
 * build do Render (`Dockerfile.prod`) não declara `ARG
 * NEXT_PUBLIC_MAPTILER_KEY` nem recebe essa env var do serviço — mesma
 * causa-raiz já corrigida para Sentry (T-59a) e Supabase (fix 2026-08-18),
 * mas nunca replicada aqui: o mapa local funciona (`.env.local` vira
 * `process.env` direto, sem Docker) e em produção o bundle carrega com a
 * chave `undefined` para sempre, mesmo que a env var exista no dashboard do
 * Render — porque o valor já foi congelado no `next build`.
 *
 * **Fix:** mesmo padrão de `lib/supabase-browser.ts` — `app/layout.tsx`
 * (Server Component, lê env var em RUNTIME) injeta `window.__MAPTILER_KEY__`
 * antes de qualquer chunk client rodar; `resolveMapTilerKey()` resolve na
 * CHAMADA (não no escopo do módulo), então funciona independente de quando o
 * bundler avalia cada arquivo. `process.env.*` continua como fallback para
 * dev/test/SSR, onde não há injeção de `window`.
 *
 * A chave do MapTiler é pública por design (webpack já a inlina no bundle
 * client sem isso) — igual à anon key do Supabase, não é segredo.
 */

declare global {
  interface Window {
    __MAPTILER_KEY__?: string;
    __MAPA_ESTILO_URL__?: string;
    __MAPA_ESTILO_HIBRIDO_URL__?: string;
  }
}

export function resolveMapTilerKey(): string {
  const w = typeof window !== "undefined" ? window : undefined;
  return w?.__MAPTILER_KEY__ || process.env.NEXT_PUBLIC_MAPTILER_KEY || "";
}

/** Só http(s): o valor vira endereço de busca do navegador e entra na CSP. */
function urlHttp(v: string | undefined): string | null {
  if (!v) return null;
  try {
    const u = new URL(v.trim());
    return u.protocol === "http:" || u.protocol === "https:" ? u.toString() : null;
  } catch {
    return null;
  }
}

/**
 * Estilo configurado (servidor próprio): `MAPA_ESTILO_URL` e, opcional, `MAPA_ESTILO_HIBRIDO_URL`. Ordem de leitura: injeção
 * do navegador, variável pública de build (`NEXT_PUBLIC_*`, literal para o Next inlinar), variável do servidor
 * (só existe no servidor e no middleware, em execução). O híbrido sem estilo próprio usa o estilo base.
 */
function estiloConfigurado(mapa: "streets-v2" | "hybrid"): string | null {
  const w = typeof window !== "undefined" ? window : undefined;
  const base = urlHttp(w?.__MAPA_ESTILO_URL__ || process.env.NEXT_PUBLIC_MAPA_ESTILO_URL || process.env.MAPA_ESTILO_URL);
  if (mapa === "streets-v2") return base;
  const hibrido = urlHttp(
    w?.__MAPA_ESTILO_HIBRIDO_URL__ || process.env.NEXT_PUBLIC_MAPA_ESTILO_HIBRIDO_URL || process.env.MAPA_ESTILO_HIBRIDO_URL
  );
  return hibrido ?? base;
}

/**
 * URL de estilo do mapa `streets-v2`/`hybrid`. Estilo configurado vence; sem ele, o do MapTiler quando há chave
 * (comportamento da instalação hospedada, inalterado); sem nenhum, null (aciona o fallback de UI).
 */
export function maptilerStyleUrl(mapa: "streets-v2" | "hybrid"): string | null {
  const configurado = estiloConfigurado(mapa);
  if (configurado) return configurado;
  const key = resolveMapTilerKey();
  return key ? `https://api.maptiler.com/maps/${mapa}/style.json?key=${key}` : null;
}
