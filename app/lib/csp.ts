/**
 * Content-Security-Policy — T-140 (achado `/code-audit` 2026-09-06):
 * `script-src` carregava `'unsafe-inline'`, que praticamente anula a CSP
 * como defesa de XSS (é o motivo dela existir). A única razão do
 * `unsafe-inline` era o `<script dangerouslySetInnerHTML>` de
 * `app/layout.tsx` que injeta config runtime (Sentry DSN, URL/anon key do
 * Supabase — T-56/T-59a: build do Render não recebe env vars do serviço,
 * o inlining em build-time não é confiável em prod).
 *
 * Fix: nonce por request, gerado no middleware (única camada que roda antes
 * de qualquer render e consegue tocar o header `Content-Security-Policy` E
 * o `<script>` no mesmo request). `'strict-dynamic'` acompanha o nonce —
 * padrão recomendado para Next.js: browsers que suportam `strict-dynamic`
 * ignoram a allowlist de host/scheme e confiam só em nonce + propagação para
 * scripts carregados por um script já confiável (os chunks do Next); quem
 * não suporta cai de volta pro nonce + `'self'`.
 *
 * `style-src` continua com `'unsafe-inline'` — fora do escopo do T-140
 * (só cobria `script-src`) e o app usa `style={{...}}` inline extensivamente
 * (ex.: `--accent-*` do tenant no Shell, fontFamily no login); migrar exigiria
 * nonce por elemento de estilo também, tarefa própria se algum dia for pedida.
 */
/** Origens externas que dependem da configuração da instalação (nenhum fornecedor fixo no código). */
export interface OrigensExternas {
  /** DSN do rastreador de erros (`NEXT_PUBLIC_SENTRY_DSN`): dele sai o host de ingestão. */
  sentryDsn?: string;
  /** URL do estilo do mapa em uso (`maptilerStyleUrl`): dela sai o host do mapa. Nunca vai inteira ao header. */
  mapaEstiloUrl?: string | null;
}

export function buildCsp(nonce: string, storageEndpoint?: string, externas: OrigensExternas = {}): string {
  return [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob: https:",
    "font-src 'self' data:",
    // Erros e mapa (Onda 3): os hosts saem do DSN e da URL de estilo configurados; sem configuração, nenhum
    // host de fornecedor entra. DSN do Sentry SaaS (oXXXX.ingest[.us].sentry.io): wildcard de CSP só casa UM label,
    // por isso o par de entradas; DSN de servidor próprio libera só a origem dele.
    // Storage (§Migracao-Neon §4): o browser só busca URL pré-assinada do
    // endpoint S3 — banco e Auth são falados só pelo servidor.
    `connect-src 'self'${origemExtra(externas.mapaEstiloUrl ?? undefined)}${origensDoDsn(externas.sentryDsn)}${origemExtra(storageEndpoint)}`,
    "worker-src 'self' blob:",
    "frame-ancestors 'none'",
    "base-uri 'self'",
    // T-224 F4 (item 18): formulário injetado não posta para outro site.
    "form-action 'self'",
    "object-src 'none'",
  ].join("; ");
}

/** Origens que o DSN libera: as do Sentry SaaS (par de wildcards) ou a origem exata de um servidor próprio. */
function origensDoDsn(dsn: string | undefined): string {
  if (!dsn) return "";
  try {
    const u = new URL(dsn);
    if (u.protocol !== "http:" && u.protocol !== "https:") return "";
    if (u.hostname.endsWith(".ingest.sentry.io") || u.hostname.endsWith(".ingest.us.sentry.io")) {
      return " https://*.ingest.sentry.io https://*.ingest.us.sentry.io";
    }
    return ` ${u.origin}`;
  } catch {
    return "";
  }
}

/**
 * Origem do endpoint de arquivos (S3/R2) configurado. Só a ORIGEM, e só
 * http/https — a URL é env var de operador, mas vai parar dentro de um
 * header de segurança, então nada além de origem entra.
 */
function origemExtra(url: string | undefined): string {
  if (!url) return "";
  try {
    const u = new URL(url);
    if (u.protocol !== "http:" && u.protocol !== "https:") return "";
    return ` ${u.origin}`;
  } catch {
    return "";
  }
}

/**
 * Escapa `<` dentro de um JSON já serializado (`JSON.stringify`) antes de
 * injetar num `<script>` inline. `JSON.stringify` NÃO escapa `</` — uma
 * string de valor contendo `</script>` fecharia a tag antes da hora e o
 * resto viraria HTML fora de contexto de script (mesma classe de bug do
 * clássico `</script>` em JSON embutido). Hoje os 3 valores injetados em
 * `app/layout.tsx` são env vars de operador, não input de usuário — mas o
 * escape é custo zero e remove a categoria de bug de vez, não só no caso atual.
 */
export function escapeInlineScriptJson(json: string): string {
  return json.replace(/</g, "\\u003c");
}
