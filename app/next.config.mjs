import { withSentryConfig } from "@sentry/nextjs/config";

/**
 * Security headers (T-51 — achado `/code-audit` 2026-08-11: zero headers de
 * segurança configurados). Escopados só para produção — o dev server
 * (webpack HMR/Fast Refresh) usa `eval()` internamente, que uma CSP estrita
 * bloquearia sem `'unsafe-eval'`.
 *
 * **`Content-Security-Policy` NÃO mora aqui (T-140, 2026-09-06):** precisa de
 * um nonce por request, que este arquivo não tem como gerar (`headers()` roda
 * uma vez no build/config, sem acesso ao request) — vive em `middleware.ts` +
 * `lib/csp.ts`. Duas fontes de CSP no mesmo response viram uma AND de duas
 * políticas (o browser exige as duas), confuso e frágil; manter 1 fonte só.
 */
const securityHeaders = [
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  {
    key: "Strict-Transport-Security",
    value: "max-age=63072000; includeSubDomains; preload",
  },
  // `/code-audit` 2026-10-18: câmera (QrScanner) e GPS (campo/jazidas) só
  // na própria origem; o resto que o app nunca usa fica desligado.
  {
    key: "Permissions-Policy",
    value: "camera=(self), geolocation=(self), microphone=(), payment=(), usb=()",
  },
  // T-224 F4 (item 18): outra aba aberta por link não pega `window.opener`
  // (COOP) e outro site não embute recurso do app por <img>/<script> (CORP).
  { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
  { key: "Cross-Origin-Resource-Policy", value: "same-origin" },
];

/**
 * Exceção do CORP: o logo do tenant/concessão é imagem pública que o
 * cliente de e-mail carrega de outra origem. Fica DEPOIS da regra geral —
 * para a mesma chave, o Next aplica a última regra que casa.
 */
const logoPublicoHeaders = {
  source: "/api/arquivos/publico/:path*",
  headers: [{ key: "Cross-Origin-Resource-Policy", value: "cross-origin" }],
};

/**
 * Mesma exceção para a logomarca dos e-mails (`/brand/pavicycle-studio-lockup.png`, ver `email-shell.ts`):
 * webmail que busca a imagem direto no navegador a bloqueava com `same-origin`. Tudo em `public/brand/` é
 * marca pública (lockup e ícones do app), sem dado de cliente.
 */
const marcaPublicaHeaders = {
  source: "/brand/:path*",
  headers: [{ key: "Cross-Origin-Resource-Policy", value: "cross-origin" }],
};

/**
 * Exceção do Referrer-Policy: estas três páginas recebem um token de uso único no endereço (`?token=`). Com a
 * política geral o navegador ainda manda o endereço completo como `Referer` nos pedidos para a própria origem
 * (scripts, fontes, links), e o token vai parar no log do proxy. Aqui nenhum `Referer` sai. O `source` casa só o
 * caminho; a query string não entra. Fica DEPOIS da regra geral (a última que casa vence).
 */
const paginasComTokenHeaders = ["/convite", "/recuperar-senha/nova", "/restaurar-conta/nova"].map((source) => ({
  source,
  headers: [{ key: "Referrer-Policy", value: "no-referrer" }],
}));

/**
 * Headers específicos do PWA (T-60):
 *   - /sw.js DEVE ser revalidado sempre (SW stale = updates presos; o
 *     browser o consulta a cada navegação, mas só se não estável em cache
 *     HTTP — no-store garante a verificação).
 *   - /manifest.webmanifest e /offline.html: leves e atualizáveis — no-cache
 *     (permite armazenar, força revalidação).
 */
const pwaHeaders = [
  {
    source: "/sw.js",
    headers: [{ key: "Cache-Control", value: "no-store, must-revalidate" }],
  },
  {
    source: "/manifest.webmanifest",
    headers: [{ key: "Cache-Control", value: "no-cache" }],
  },
  {
    source: "/offline.html",
    headers: [{ key: "Cache-Control", value: "no-cache" }],
  },
];

/**
 * @type {import('next').NextConfig}
 */
const nextConfig = {
  reactStrictMode: true,
  // T-224 F4 (item 18): sem `x-powered-by: Next.js` na resposta.
  poweredByHeader: false,
  // T-56: standalone gera `.next/standalone/` com node_modules mínimo +
  // server.js (sem precisar de `next start`). Reduz imagem de produção
  // (apenas runner copia `.next/standalone` + `.next/static` + `public/`).
  output: "standalone",
  // typedRoutes: desativado temporariamente — volta quando as rotas
  // estáveis das Fases B+C existirem e pudermos tipá-las sem friction.
  // experimental: { typedRoutes: true },
  // Padrão do Next é 1 MB por Server Action: derrubava foto de campo (8 MB),
  // PDF de NF-e e anexo de tarefa (10 MB) — todos sobem por Server Action.
  experimental: {
    serverActions: { bodySizeLimit: "10mb" },
  },
  // T-111: instrumentationHook saiu de experimental — instrumentation.ts
  // roda por padrão no Next 15. outputFileTracingIncludes também virou
  // opção estável de top-level.
  // T-59a: standalone output precisa dos arquivos do Sentry traçados para
  // dentro de .next/standalone (deploy Render/Docker).
  outputFileTracingIncludes: {
    "/**": ["./node_modules/@sentry/**"],
  },
  // unzipper >= 0.12 (override do package.json) faz `require` de
  // `@aws-sdk/client-s3` na fonte S3, que o app não usa (exceljs só lê buffer);
  // sem este alias o build falha com "Module not found".
  // Next 16 empacota com Turbopack (padrão em dev e build): vale `turbopack.resolveAlias`.
  // O `webpack()` abaixo só vale em `next build --webpack` (saída de emergência).
  turbopack: {
    resolveAlias: { "@aws-sdk/client-s3": "./lib/modulo-vazio.ts" },
  },
  webpack(config) {
    config.resolve.alias = { ...config.resolve.alias, "@aws-sdk/client-s3": false };
    return config;
  },
  async headers() {
    if (process.env.NODE_ENV !== "production") return [];
    return [
      { source: "/(.*)", headers: securityHeaders },
      logoPublicoHeaders,
      marcaPublicaHeaders,
      ...paginasComTokenHeaders,
      ...pwaHeaders,
    ];
  },
};

// T-59a: Sentry — sem upload de sourcemaps (exige SENTRY_AUTH_TOKEN/org/
// project; adicioná-lo é decisão futura), silencioso para não poluir build.
export default withSentryConfig(nextConfig, {
  silent: true,
  sourcemaps: { disable: true },
});
