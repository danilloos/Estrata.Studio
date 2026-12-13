import "server-only";

import { AwsClient } from "aws4fetch";
import { logger } from "@/lib/logger";
import { spApagar, spEnviar, spLink, tenantsSharePoint } from "@/lib/neon/storage_sharepoint";

/**
 * Armazenamento de arquivos em S3 compatível (Cloudflare R2 em produção) —
 * SPECS §Migracao-Neon §4, fase M4.
 *
 * Mesma API que o código usava do Supabase Storage (`storage.from(bucket)
 * .upload/createSignedUrl(s)/remove/getPublicUrl`), para os chamadores não
 * mudarem. Os "buckets" antigos viram prefixo dentro de UM bucket S3:
 * `<bucket>/<path>`.
 *
 * Isolamento por tenant: no Supabase era policy em `storage.objects`. Aqui
 * o cliente do USUÁRIO recebe `tenantAtual()` e recusa qualquer caminho cujo
 * primeiro segmento não seja o tenant corrente — o mesmo critério das
 * policies (migs 0008/0089). O cliente ADMIN não tem essa trava (é o
 * equivalente ao service_role).
 *
 * Cliente no SharePoint (T-280, SPECS §Storage-SharePoint): se o primeiro segmento do caminho (o tenant)
 * está em `STORAGE_SHAREPOINT_TENANTS`, upload/link/remoção vão para o SharePoint do cliente
 * (`storage_sharepoint.ts`); o resto segue no S3. Bucket público (`tenant-logos`) nunca vai para lá.
 * Leitura de objeto antigo que só existe no R2: serve o link do R2 e copia para o SharePoint em segundo plano.
 *
 * Leitura pública (`tenant-logos`): sem bucket público — `getPublicUrl`
 * aponta para `/api/arquivos/publico/...`, que só serve esse prefixo.
 */

export type StorageError = { message: string; statusCode?: string };
type R<T> = { data: T; error: StorageError | null };

const PUBLICOS = new Set(["tenant-logos"]);

/**
 * Únicos tipos servidos pela rota pública (T-177). Ela responde na ORIGEM do
 * app: HTML ou SVG ali seria XSS armazenado. Tipo → extensão do objeto.
 */
export const IMAGEM_PUBLICA_EXT: Record<string, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/webp": "webp",
  "image/gif": "gif",
};
const URL_ASSINADA_MAX_S = 7 * 24 * 60 * 60;

function cfg() {
  const endpoint = process.env.STORAGE_S3_ENDPOINT;
  const bucket = process.env.STORAGE_S3_BUCKET;
  const accessKeyId = process.env.STORAGE_S3_ACCESS_KEY_ID;
  const secretAccessKey = process.env.STORAGE_S3_SECRET_ACCESS_KEY;
  if (!endpoint || !bucket || !accessKeyId || !secretAccessKey) {
    throw new Error("[storage] STORAGE_S3_* não configurado");
  }
  return {
    endpoint: endpoint.replace(/\/+$/, ""),
    bucket,
    client: new AwsClient({
      accessKeyId,
      secretAccessKey,
      service: "s3",
      region: process.env.STORAGE_S3_REGION || "auto",
    }),
  };
}

function chave(bucket: string, path: string): string {
  const limpo = path.replace(/^\/+/, "");
  if (!limpo || limpo.includes("..") || limpo.includes("\\")) {
    throw new Error(`[storage] caminho inválido: ${path}`);
  }
  return `${bucket}/${limpo}`;
}

function objUrl(c: ReturnType<typeof cfg>, key: string): string {
  return `${c.endpoint}/${c.bucket}/${key.split("/").map(encodeURIComponent).join("/")}`;
}

function erro(e: unknown, statusCode?: string): StorageError {
  return { message: e instanceof Error ? e.message : String(e), statusCode };
}

export type TenantResolver = () => Promise<string | null>;

export function criarStorage(opts: { tenantAtual?: TenantResolver }) {
  async function checarTenant(path: string) {
    if (!opts.tenantAtual) return;
    const tenant = await opts.tenantAtual();
    const primeiro = path.replace(/^\/+/, "").split("/")[0];
    if (!tenant || primeiro !== tenant) {
      throw Object.assign(new Error("acesso negado ao arquivo de outro tenant"), { statusCode: "403" });
    }
  }

  function fromS3(bucket: string) {
    return {
      async upload(
        path: string,
        file: Blob | ArrayBuffer | Uint8Array,
        o?: { contentType?: string; upsert?: boolean; cacheControl?: string }
      ): Promise<R<{ path: string } | null>> {
        try {
          await checarTenant(path);
          const c = cfg();
          const key = chave(bucket, path);
          if (!o?.upsert) {
            const head = await c.client.fetch(objUrl(c, key), { method: "HEAD" });
            if (head.ok) return { data: null, error: { message: "The resource already exists", statusCode: "409" } };
          }
          const corpo = file instanceof Blob ? await file.arrayBuffer() : file;
          const tipo = o?.contentType ?? (file instanceof Blob && file.type ? file.type : "application/octet-stream");
          const headers: Record<string, string> = { "Content-Type": tipo };
          if (o?.cacheControl) headers["Cache-Control"] = `max-age=${o.cacheControl}`;
          // Não usar `client.fetch` no PUT: ele entrega ao fetch global um
          // `Request` pronto, e o fetch patchado do Next (dentro de um request
          // do app) reconstrói esse Request com `body: req.body` — um stream,
          // sem o tamanho. O undici então manda `Transfer-Encoding: chunked` e
          // o R2 recusa com 411 (smoke M7, 2026-10-08). Assinar e chamar
          // `fetch(url, init)` com o ArrayBuffer preserva o Content-Length.
          const assinado = await c.client.sign(objUrl(c, key), { method: "PUT", body: corpo as BodyInit, headers });
          const res = await fetch(assinado.url, { method: "PUT", headers: assinado.headers, body: corpo as BodyInit });
          if (!res.ok) return { data: null, error: { message: `upload falhou (${res.status})`, statusCode: String(res.status) } };
          return { data: { path }, error: null };
        } catch (e) {
          return { data: null, error: erro(e, (e as { statusCode?: string }).statusCode) };
        }
      },

      async createSignedUrl(path: string, expiresIn: number): Promise<R<{ signedUrl: string } | null>> {
        try {
          await checarTenant(path);
          const c = cfg();
          const url = new URL(objUrl(c, chave(bucket, path)));
          url.searchParams.set("X-Amz-Expires", String(Math.min(Math.max(1, Math.floor(expiresIn)), URL_ASSINADA_MAX_S)));
          const assinado = await c.client.sign(url.toString(), { method: "GET", aws: { signQuery: true } });
          return { data: { signedUrl: assinado.url }, error: null };
        } catch (e) {
          return { data: null, error: erro(e, (e as { statusCode?: string }).statusCode) };
        }
      },

      async createSignedUrls(
        paths: string[],
        expiresIn: number
      ): Promise<R<{ path: string; signedUrl: string | null; error: string | null }[] | null>> {
        const out: { path: string; signedUrl: string | null; error: string | null }[] = [];
        for (const p of paths) {
          const r = await this.createSignedUrl(p, expiresIn);
          out.push({ path: p, signedUrl: r.data?.signedUrl ?? null, error: r.error?.message ?? null });
        }
        return { data: out, error: null };
      },

      async remove(paths: string[]): Promise<R<{ name: string }[] | null>> {
        try {
          const c = cfg();
          for (const p of paths) {
            await checarTenant(p);
            const res = await c.client.fetch(objUrl(c, chave(bucket, p)), { method: "DELETE" });
            if (!res.ok && res.status !== 404) {
              return { data: null, error: { message: `remoção falhou (${res.status})`, statusCode: String(res.status) } };
            }
          }
          return { data: paths.map((name) => ({ name })), error: null };
        } catch (e) {
          return { data: null, error: erro(e, (e as { statusCode?: string }).statusCode) };
        }
      },

      getPublicUrl(path: string): { data: { publicUrl: string } } {
        if (!PUBLICOS.has(bucket)) throw new Error(`[storage] bucket ${bucket} não é público`);
        return { data: { publicUrl: `/api/arquivos/publico/${bucket}/${path.replace(/^\/+/, "")}` } };
      },
    };
  }

  /** Driver SharePoint vale para este caminho? (tenant na lista, bucket não público.) */
  function noSharePoint(bucket: string, path: string): boolean {
    if (PUBLICOS.has(bucket)) return false;
    const tenants = tenantsSharePoint();
    return tenants.size > 0 && tenants.has(path.replace(/^\/+/, "").split("/")[0].toLowerCase());
  }

  const copiando = new Set<string>();
  /** Melhor esforço: traz do R2 para o SharePoint; falha só vira aviso (a tela já tem o link do R2). */
  function copiarParaSharePoint(bucket: string, path: string): void {
    const key = chave(bucket, path);
    if (copiando.has(key)) return;
    copiando.add(key);
    void (async () => {
      try {
        const c = cfg();
        const res = await c.client.fetch(objUrl(c, key), { method: "GET" });
        if (!res.ok) return;
        const tipo = res.headers.get("content-type") ?? "application/octet-stream";
        await spEnviar(key, new Uint8Array(await res.arrayBuffer()), { contentType: tipo, substituir: false });
      } catch (e) {
        logger.warn({ status: (e as { status?: number }).status }, "[storage.sp] cópia do R2 falhou");
      } finally {
        copiando.delete(key);
      }
    })();
  }

  function from(bucket: string) {
    const s3 = fromS3(bucket);
    return {
      async upload(
        path: string,
        file: Blob | ArrayBuffer | Uint8Array,
        o?: { contentType?: string; upsert?: boolean; cacheControl?: string }
      ): Promise<R<{ path: string } | null>> {
        if (!noSharePoint(bucket, path)) return s3.upload(path, file, o);
        try {
          await checarTenant(path);
          const corpo = file instanceof Blob ? new Uint8Array(await file.arrayBuffer()) : new Uint8Array(file as ArrayBuffer);
          const tipo = o?.contentType ?? (file instanceof Blob && file.type ? file.type : "application/octet-stream");
          const gravou = await spEnviar(chave(bucket, path), corpo, { contentType: tipo, substituir: Boolean(o?.upsert) });
          if (!gravou) return { data: null, error: { message: "The resource already exists", statusCode: "409" } };
          return { data: { path }, error: null };
        } catch (e) {
          return { data: null, error: erro(e, String((e as { status?: number }).status ?? (e as { statusCode?: string }).statusCode ?? "")) };
        }
      },

      // Validade pedida é ignorada no SharePoint: o link pré-autenticado da Graph vale ~1 h.
      async createSignedUrl(path: string, expiresIn: number): Promise<R<{ signedUrl: string } | null>> {
        if (!noSharePoint(bucket, path)) return s3.createSignedUrl(path, expiresIn);
        try {
          await checarTenant(path);
          const url = await spLink(chave(bucket, path));
          if (url) return { data: { signedUrl: url }, error: null };
          // Não está no SharePoint: foto antiga ainda no R2?
          const c = cfg();
          const head = await c.client.fetch(objUrl(c, chave(bucket, path)), { method: "HEAD" });
          if (!head.ok) return { data: null, error: { message: "Object not found", statusCode: "404" } };
          copiarParaSharePoint(bucket, path);
          return s3.createSignedUrl(path, expiresIn);
        } catch (e) {
          return { data: null, error: erro(e, String((e as { status?: number }).status ?? (e as { statusCode?: string }).statusCode ?? "")) };
        }
      },

      async createSignedUrls(
        paths: string[],
        expiresIn: number
      ): Promise<R<{ path: string; signedUrl: string | null; error: string | null }[] | null>> {
        const out: { path: string; signedUrl: string | null; error: string | null }[] = [];
        for (let i = 0; i < paths.length; i += 5) {
          const lote = await Promise.all(
            paths.slice(i, i + 5).map(async (p) => {
              const r = await this.createSignedUrl(p, expiresIn);
              return { path: p, signedUrl: r.data?.signedUrl ?? null, error: r.error?.message ?? null };
            })
          );
          out.push(...lote);
        }
        return { data: out, error: null };
      },

      async remove(paths: string[]): Promise<R<{ name: string }[] | null>> {
        for (const p of paths) {
          if (!noSharePoint(bucket, p)) {
            const r = await s3.remove([p]);
            if (r.error) return r;
            continue;
          }
          try {
            await checarTenant(p);
            await spApagar(chave(bucket, p));
          } catch (e) {
            return { data: null, error: erro(e, String((e as { status?: number }).status ?? (e as { statusCode?: string }).statusCode ?? "")) };
          }
          // LGPD: a cópia antiga no R2 (se ainda houver) também precisa sair.
          if (s3Configurado()) {
            const r = await s3.remove([p]);
            if (r.error) return r;
          }
        }
        return { data: paths.map((name) => ({ name })), error: null };
      },

      getPublicUrl: s3.getPublicUrl,
    };
  }

  return { from };
}

function s3Configurado(): boolean {
  try {
    cfg();
    return true;
  } catch {
    return false;
  }
}

/** Lê um objeto público (só `tenant-logos`) — usado pela rota `/api/arquivos/publico`. */
export async function lerPublico(bucket: string, path: string): Promise<Response | null> {
  if (!PUBLICOS.has(bucket)) return null;
  const c = cfg();
  const res = await c.client.fetch(objUrl(c, chave(bucket, path)), { method: "GET" });
  return res.ok ? res : null;
}
