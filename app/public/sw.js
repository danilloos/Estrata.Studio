/* ===========================================================================
 * PaviCycle Service Worker (T-60 — ADR-002 D4)
 * ===========================================================================
 * Vanilla, zero dependências. Duas caches versionadas:
 *   pavicycle-static-v{V} — cache-first: _next/static (hash), fonts, brand
 *   pavicycle-nav-v{V}    — runtime de navegações (network-first)
 *
 * Política por request (ADR-002 D4):
 *   navegação (mode navigate)  → network-first; cacheia só 200 NÃO-redirect
 *                                (307 do middleware de auth não polui);
 *                                falha → cache → /offline.html
 *   _next/static, /fonts, /brand → cache-first (imutáveis por hash/caminho)
 *   /api/* e cross-origin      → sempre rede (nunca intercepta)
 *   RSC prefetch (?_rsc / header RSC) → sempre rede
 *   POST (Server Actions)      → nunca intercepta (falha natural → UI enfileira)
 *
 * Update: automático — skipWaiting() no install + clients.claim() no activate.
 * Logout limpa caches via clearOfflineData() (lib/offline/db.ts); mensagem
 * {type:'LIMPAR_CACHE'} apaga o cache de navegação (logout e chegada em /login).
 * ========================================================================== */

// A página offline.html entra no cache na instalação: mudou só ela, mude algum byte aqui (última: nome e símbolo novos, 2026-12-29).
const VERSION = "v1";
const STATIC_CACHE = `pavicycle-static-${VERSION}`;
const NAV_CACHE = `pavicycle-nav-${VERSION}`;
const OFFLINE_URL = "/offline.html";

const PRECACHE = [OFFLINE_URL];

/** Caminhos cache-first de estáticos. */
function isStaticAsset(pathname) {
  return (
    pathname.startsWith("/_next/static/") ||
    pathname.startsWith("/fonts/") ||
    pathname.startsWith("/brand/") ||
    pathname === "/manifest.webmanifest" ||
    pathname === "/favicon.ico"
  );
}

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(STATIC_CACHE)
      .then((cache) => cache.addAll(PRECACHE))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((k) => !k.endsWith(VERSION))
            .map((k) => caches.delete(k))
        )
      )
      .then(() => self.clients.claim())
  );
});

// Cliente pede a limpeza do cache de páginas (HTML autenticado) no logout e
// ao chegar em /login (sessão expirada). Estáticos e /offline.html ficam.
self.addEventListener("message", (event) => {
  if (event.data && event.data.type === "LIMPAR_CACHE") {
    event.waitUntil(caches.delete(NAV_CACHE));
  }
  // T-250.5 (DECISÃO-83): cópia local da saída sem internet. Com sinal, a tela da usina pede as páginas
  // dos lotes abertos; elas entram no cache de navegação (mesma regra: só 200 não-redirect). Só /saidas.
  if (event.data && event.data.type === "GUARDAR_PAGINAS" && Array.isArray(event.data.urls)) {
    const urls = event.data.urls.filter((u) => typeof u === "string" && u.startsWith("/saidas"));
    event.waitUntil(guardarPaginas(urls));
  }
});

async function guardarPaginas(urls) {
  const cache = await caches.open(NAV_CACHE);
  for (const u of urls) {
    try {
      const response = await fetch(u, { credentials: "same-origin" });
      if (response && response.status === 200 && !response.redirected) {
        await cache.put(u, response.clone());
      }
    } catch (err) {
      // sem rede no meio: a cópia anterior fica
    }
  }
}

self.addEventListener("fetch", (event) => {
  const { request } = event;

  // Só GET same-origin; POST (actions/sync) e cross-origin (Supabase, Sentry,
  // MapTiler) passam direto pela rede.
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // API nunca é cacheada (auth + sync + proxies).
  if (url.pathname.startsWith("/api/")) return;

  // RSC prefetch do Next (link hover): sempre rede.
  if (url.searchParams.has("_rsc") || request.headers.get("RSC") === "1") {
    return;
  }

  if (isStaticAsset(url.pathname)) {
    event.respondWith(cacheFirst(request));
    return;
  }

  if (request.mode === "navigate") {
    event.respondWith(networkFirstNavigation(request));
    return;
  }

  // Demais same-origin GET (fontes inline, etc.): rede com fallback leve.
  event.respondWith(
    fetch(request).catch(() => caches.match(request))
  );
});

// ---------------------------------------------------------------------------
// Estratégias
// ---------------------------------------------------------------------------

async function cacheFirst(request) {
  const cached = await caches.match(request);
  if (cached) return cached;
  try {
    const response = await fetch(request);
    if (response && response.status === 200) {
      const cache = await caches.open(STATIC_CACHE);
      cache.put(request, response.clone());
    }
    return response;
  } catch (err) {
    const cached = await caches.match(request);
    if (cached) return cached;
    throw err;
  }
}

async function networkFirstNavigation(request) {
  const cache = await caches.open(NAV_CACHE);
  try {
    const response = await fetch(request);
    // Só cacheia resposta final 200 não-redirect — o middleware devolve 307
    // para /login quando deslogado; cachear isso serviria login offline.
    // A própria tela /login também não entra: reaparecer offline sem sessão
    // é inútil e ela é o gatilho da limpeza.
    const ehLogin = new URL(request.url).pathname === "/login";
    if (response && response.status === 200 && !response.redirected && !ehLogin) {
      cache.put(request, response.clone());
    }
    return response;
  } catch (err) {
    const cached = await cache.match(request);
    if (cached) return cached;
    // O aplicativo abre em "/", que só redireciona e nunca entra no cache: sem sinal, vai à tela de entrada guardada.
    if (new URL(request.url).pathname === "/") {
      for (const tela of ["/home", "/descarga", "/saidas"]) {
        if (await cache.match(tela)) return Response.redirect(new URL(tela, self.location.origin), 302);
      }
    }
    const offline = await caches.match(OFFLINE_URL);
    if (offline) return offline;
    throw err;
  }
}
