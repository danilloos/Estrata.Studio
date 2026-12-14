/**
 * Redação de dados sensíveis — fonte única compartilhada entre o logger
 * (pino `redact`) e o Sentry (`beforeSend`).
 *
 * Módulo neutro, SEM "server-only": o bundle client do Sentry também
 * importa daqui (T-59).
 */

/**
 * Chaves sensíveis (minúsculas). O Sentry (`redactValue`) censura a chave em
 * qualquer nível do evento.
 */
const CHAVES_SENSIVEIS = [
  "password",
  "senha",
  "token",
  "authorization",
  "cookie",
  "email",
  "cpf",
  "cnpj",
  "service_role_key",
  "access_token",
  "refresh_token",
];

/**
 * Paths de redact do pino. O pino só censura o path exato: cada chave vale na
 * raiz (`email`) e um nível abaixo (`*.email`) — antes, metade delas só valia
 * num dos dois (T-224 F4, C-21).
 */
export const REDACT_PATHS = CHAVES_SENSIVEIS.flatMap((k) => [k, `*.${k}`]);

const SENSITIVE_KEYS = new Set(CHAVES_SENSIVEIS);

const CENSOR = "[REDACTED]";

/**
 * Clone profundo censurando valores cuja chave (case-insensitive) é
 * sensível. Objetos ciclícos preservam a referência original via
 * `seen` (não entram no clone, evitando loop infinito).
 */
export function redactValue<T>(value: T): T {
  return walk(value, new WeakSet<object>());
}

function walk<T>(value: T, seen: WeakSet<object>): T {
  if (value === null || typeof value !== "object") return value;
  if (seen.has(value as object)) return value;
  seen.add(value as object);
  if (Array.isArray(value)) {
    return value.map((v) => walk(v, seen)) as unknown as T;
  }
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    out[k] = SENSITIVE_KEYS.has(k.toLowerCase()) ? CENSOR : walk(v, seen);
  }
  return out as T;
}

const semQuery = (u: unknown): unknown => (typeof u === "string" ? u.split(/[?#]/)[0] : u);

/** Cabeçalhos que levam credencial ou IP do usuário (qualquer caixa). */
const CABECALHOS_PROIBIDOS = /^(cookie|set-cookie|authorization|proxy-authorization|x-forwarded-for|x-real-ip|forwarded|x-client-ip|cf-connecting-ip|true-client-ip)$/i;

/** Campos de identidade de `event.user` que o app não envia ao monitor. */
const CHAVES_USUARIO = ["email", "ip_address", "username"];

/** Chaves de `breadcrumbs[].data` que carregam URL (fetch/xhr: `url`; navegação: `to`/`from`). */
const CHAVES_URL_BREADCRUMB = ["url", "to", "from"];

/**
 * `beforeSend` do Sentry: censura por chave (`redactValue`) e tira query/hash
 * das URLs — os tokens de uso único de convite, redefinição de senha e
 * restauração de conta vivem na query string (T-191a). Devolve um clone.
 */
export function redactEventoSentry<T>(event: T): T {
  const e = redactValue(event) as {
    request?: { url?: unknown; query_string?: unknown; cookies?: unknown; data?: unknown; headers?: Record<string, unknown> };
    user?: Record<string, unknown>;
    breadcrumbs?: { data?: Record<string, unknown> }[];
  };
  if (e.request) {
    e.request.url = semQuery(e.request.url);
    delete e.request.query_string;
    // Segunda barreira (Sentry 11 coleta cookie e corpo por padrão): o app nunca os manda.
    delete e.request.cookies;
    delete e.request.data;
    if (e.request.headers && typeof e.request.headers === "object") {
      for (const k of Object.keys(e.request.headers)) {
        if (CABECALHOS_PROIBIDOS.test(k)) delete e.request.headers[k];
      }
    }
  }
  if (e.user && typeof e.user === "object") {
    for (const k of CHAVES_USUARIO) delete e.user[k];
  }
  if (Array.isArray(e.breadcrumbs)) {
    for (const b of e.breadcrumbs) {
      if (!b?.data) continue;
      for (const k of CHAVES_URL_BREADCRUMB) if (k in b.data) b.data[k] = semQuery(b.data[k]);
    }
  }
  return e as T;
}
