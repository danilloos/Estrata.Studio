import "server-only";

import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from "node:crypto";
import { logger } from "@/lib/logger";

/**
 * Driver SharePoint (Microsoft Graph v1.0) do armazenamento — T-280, DECISÃO-105. SPECS §Storage-SharePoint.
 *
 * Fotos e anexos dos clientes listados em `STORAGE_SHAREPOINT_TENANTS` vão para a biblioteca do site
 * SharePoint escolhido pelo operador (`SP_DRIVE_ID`), sob a pasta `SP_ROOT_ITEM_ID`, em nome do usuário que consentiu
 * (credencial DELEGADA: refresh token). Quem escolhe o driver é `lib/neon/storage.ts`; este arquivo só fala
 * com a Graph e não conhece tenant nem bucket — recebe a chave relativa `<bucket>/<caminho>`.
 *
 * Token: access_token em cache na memória até 2 min antes de expirar. O refresh token rotaciona a cada uso;
 * o mais novo fica em `public.sp_credencial` (cifrado AES-256-GCM aqui no app, chave derivada de
 * `SP_CLIENT_SECRET` — a chave nunca vai ao banco). Sem linha no banco vale `SP_REFRESH_TOKEN`.
 *
 * Nunca logar token, cabeçalho Authorization, corpo de resposta nem URL pré-autenticada.
 */

const GRAPH = "https://graph.microsoft.com/v1.0";
const ESCOPO = "https://graph.microsoft.com/Files.ReadWrite.All offline_access";
const LIMITE_PUT_SIMPLES = 4 * 1024 * 1024;
/** Múltiplo de 320 KiB (exigência da Graph nas partes do upload session). */
const PARTE = 320 * 1024 * 10;
const MARGEM_TOKEN_MS = 2 * 60_000;
const ESPERA_MAX_MS = 30_000;
const TENTATIVAS_LIMITE = 2;

export type SpLink = { url: string };

export class SpErro extends Error {
  constructor(
    message: string,
    readonly status?: number
  ) {
    super(message);
  }
}

// --- configuração ---------------------------------------------------------

/** UUIDs de tenant (separados por vírgula) que gravam no SharePoint. Vazio = ninguém. */
export function tenantsSharePoint(env: Readonly<Record<string, string | undefined>> = process.env): Set<string> {
  return new Set(
    (env.STORAGE_SHAREPOINT_TENANTS ?? "")
      .split(",")
      .map((t) => t.trim().toLowerCase())
      .filter(Boolean)
  );
}

function cfg() {
  const e = process.env;
  const tenant = e.SP_TENANT_ID;
  const clientId = e.SP_CLIENT_ID;
  const clientSecret = e.SP_CLIENT_SECRET;
  const drive = e.SP_DRIVE_ID;
  const raiz = e.SP_ROOT_ITEM_ID;
  if (!tenant || !clientId || !clientSecret || !drive || !raiz) throw new SpErro("[storage] SP_* não configurado");
  return { tenant, clientId, clientSecret, drive, raiz, refreshInicial: e.SP_REFRESH_TOKEN };
}

// --- refresh token durável (cifrado) --------------------------------------

function chaveCifra(segredo: string): Buffer {
  return Buffer.from(hkdfSync("sha256", segredo, "pavicycle-sp-credencial", "refresh-token", 32));
}

export function cifrar(texto: string, segredo: string): string {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", chaveCifra(segredo), iv);
  const ct = Buffer.concat([c.update(texto, "utf8"), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), ct]).toString("base64");
}

export function decifrar(b64: string, segredo: string): string {
  const raw = Buffer.from(b64, "base64");
  const d = createDecipheriv("aes-256-gcm", chaveCifra(segredo), raw.subarray(0, 12));
  d.setAuthTag(raw.subarray(12, 28));
  return Buffer.concat([d.update(raw.subarray(28)), d.final()]).toString("utf8");
}

async function lerRefresh(c: ReturnType<typeof cfg>): Promise<string | undefined> {
  try {
    const { adminSql } = await import("@/lib/supabase-admin");
    const linhas = await adminSql()<{ valor_cifrado: string }[]>`select valor_cifrado from public.sp_credencial where id = 'graph'`;
    if (linhas[0]) return decifrar(linhas[0].valor_cifrado, c.clientSecret);
  } catch {
    logger.warn("[storage.sp] refresh token do banco indisponível; usando o do ambiente");
  }
  return c.refreshInicial;
}

async function gravarRefresh(c: ReturnType<typeof cfg>, token: string): Promise<void> {
  try {
    const { adminSql } = await import("@/lib/supabase-admin");
    const valor = cifrar(token, c.clientSecret);
    await adminSql()`insert into public.sp_credencial (id, valor_cifrado) values ('graph', ${valor})
      on conflict (id) do update set valor_cifrado = excluded.valor_cifrado, atualizado_em = now()`;
  } catch {
    logger.warn("[storage.sp] refresh token novo não gravado no banco");
  }
}

// --- access token ---------------------------------------------------------

let cache: { token: string; expira: number } | null = null;
let emVoo: Promise<string> | null = null;

/** Só para teste. */
export function _limparCacheSharePoint(): void {
  cache = null;
  emVoo = null;
}

async function renovar(): Promise<string> {
  const c = cfg();
  const refresh = await lerRefresh(c);
  if (!refresh) throw new SpErro("[storage] sem refresh token do SharePoint (banco vazio e SP_REFRESH_TOKEN ausente)");
  const res = await fetch(`https://login.microsoftonline.com/${encodeURIComponent(c.tenant)}/oauth2/v2.0/token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: c.clientId,
      client_secret: c.clientSecret,
      grant_type: "refresh_token",
      refresh_token: refresh,
      scope: ESCOPO,
    }),
  });
  const corpo = (await res.json().catch(() => ({}))) as {
    access_token?: string;
    refresh_token?: string;
    expires_in?: number;
    error?: string;
  };
  if (!res.ok || !corpo.access_token) {
    // Só o status e o código do erro (ex.: invalid_grant) — nunca o corpo inteiro.
    logger.warn({ status: res.status, codigo: corpo.error }, "[storage.sp] troca de token falhou");
    throw new SpErro(`troca de token falhou (${res.status})`, res.status);
  }
  cache = { token: corpo.access_token, expira: Date.now() + (corpo.expires_in ?? 3600) * 1000 - MARGEM_TOKEN_MS };
  if (corpo.refresh_token && corpo.refresh_token !== refresh) await gravarRefresh(c, corpo.refresh_token);
  return corpo.access_token;
}

async function tokenAcesso(forcar = false): Promise<string> {
  if (!forcar && cache && cache.expira > Date.now()) return cache.token;
  if (forcar) cache = null;
  emVoo ??= renovar().finally(() => {
    emVoo = null;
  });
  return emVoo;
}

// --- chamada à Graph (renova 401 uma vez; respeita Retry-After em 429/503) -

const dormir = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

async function graph(url: string, init: RequestInit & { semAuth?: boolean } = {}): Promise<Response> {
  const { semAuth, ...resto } = init;
  let renovou = false;
  let esperas = 0;
  for (;;) {
    const headers = new Headers(resto.headers);
    if (!semAuth) headers.set("Authorization", `Bearer ${await tokenAcesso(false)}`);
    const res = await fetch(url, { ...resto, headers });
    if (res.status === 401 && !semAuth && !renovou) {
      renovou = true;
      await tokenAcesso(true);
      continue;
    }
    if ((res.status === 429 || res.status === 503) && esperas < TENTATIVAS_LIMITE) {
      esperas += 1;
      const seg = Number(res.headers.get("Retry-After"));
      await dormir(Math.min(Number.isFinite(seg) && seg >= 0 ? seg * 1000 : 1000, ESPERA_MAX_MS));
      continue;
    }
    return res;
  }
}

// --- operações ------------------------------------------------------------

/** Chave relativa `<bucket>/<caminho>` → caminho dentro da pasta raiz, segmento a segmento. */
function caminhoItem(chave: string): string {
  return chave
    .split("/")
    .map((s) => encodeURIComponent(s.replace(/["*:<>?|]/g, "_")))
    .join("/");
}

function urlItem(c: ReturnType<typeof cfg>, chave: string, sufixo = ""): string {
  return `${GRAPH}/drives/${encodeURIComponent(c.drive)}/items/${encodeURIComponent(c.raiz)}:/${caminhoItem(chave)}${sufixo}`;
}

/** `true` gravou; `false` já existia (e `substituir` era falso). Outro erro lança `SpErro`. */
export async function spEnviar(
  chave: string,
  corpo: Uint8Array,
  o: { contentType: string; substituir: boolean }
): Promise<boolean> {
  const c = cfg();
  const conflito = o.substituir ? "replace" : "fail";
  if (corpo.byteLength <= LIMITE_PUT_SIMPLES) {
    const res = await graph(urlItem(c, chave, `:/content?@microsoft.graph.conflictBehavior=${conflito}`), {
      method: "PUT",
      headers: { "Content-Type": o.contentType },
      body: corpo as BodyInit,
    });
    if (res.status === 409 && !o.substituir) return false;
    if (!res.ok) throw new SpErro(`upload falhou (${res.status})`, res.status);
    return true;
  }
  const sessao = await graph(urlItem(c, chave, ":/createUploadSession"), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ item: { "@microsoft.graph.conflictBehavior": conflito } }),
  });
  if (sessao.status === 409 && !o.substituir) return false;
  if (!sessao.ok) throw new SpErro(`sessão de upload falhou (${sessao.status})`, sessao.status);
  const { uploadUrl } = (await sessao.json()) as { uploadUrl?: string };
  if (!uploadUrl) throw new SpErro("sessão de upload sem uploadUrl");
  const total = corpo.byteLength;
  for (let ini = 0; ini < total; ini += PARTE) {
    const fim = Math.min(ini + PARTE, total);
    // A URL da sessão já é pré-autenticada: sem Authorization.
    const res = await graph(uploadUrl, {
      method: "PUT",
      semAuth: true,
      headers: { "Content-Range": `bytes ${ini}-${fim - 1}/${total}`, "Content-Type": "application/octet-stream" },
      body: corpo.subarray(ini, fim) as BodyInit,
    });
    if (!res.ok) {
      await graph(uploadUrl, { method: "DELETE", semAuth: true }).catch(() => undefined);
      throw new SpErro(`parte do upload falhou (${res.status})`, res.status);
    }
  }
  return true;
}

/** Link pré-autenticado do item (`@microsoft.graph.downloadUrl`, ~1 h). `null` = não existe no SharePoint. */
export async function spLink(chave: string): Promise<string | null> {
  const res = await graph(urlItem(cfg(), chave));
  if (res.status === 404) return null;
  if (!res.ok) throw new SpErro(`leitura falhou (${res.status})`, res.status);
  const item = (await res.json()) as { "@microsoft.graph.downloadUrl"?: string };
  const url = item["@microsoft.graph.downloadUrl"];
  if (!url) throw new SpErro("item sem downloadUrl");
  return url;
}

/** Apaga o item. 404 conta como apagado. */
export async function spApagar(chave: string): Promise<void> {
  const res = await graph(urlItem(cfg(), chave), { method: "DELETE" });
  if (!res.ok && res.status !== 404) throw new SpErro(`remoção falhou (${res.status})`, res.status);
}
