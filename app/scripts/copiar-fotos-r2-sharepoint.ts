/**
 * T-280: copia fotos e anexos de UM cliente do R2 para o SharePoint dele (SPECS §Storage-SharePoint).
 * Lista as chaves em uso no banco (`fn_chaves_foto_em_uso`, migration 0144) com o prefixo do cliente e,
 * para cada bucket, copia o que existe no R2 e ainda não existe no SharePoint. Idempotente; não apaga o R2.
 * Precisa das credenciais do R2 (STORAGE_S3_*) e do SharePoint (SP_*) juntas, e do banco (DATABASE_URL_ADMIN).
 *
 *   DATABASE_URL_ADMIN="postgresql://…" npx vite-node -c vitest.config.ts scripts/copiar-fotos-r2-sharepoint.ts -- --tenant <uuid> [--seco]
 */
import { adminSql } from "@/lib/supabase-admin";
import { criarStorage } from "@/lib/neon/storage";
import { spEnviar, spLink } from "@/lib/neon/storage_sharepoint";

const BUCKETS = ["campo-fotos", "nfe-anexos", "tarefa-anexos", "sondagem-anexos"] as const;
const args = process.argv.slice(2);
const tenant = args[args.indexOf("--tenant") + 1] ?? "";
const seco = args.includes("--seco");
if (!/^[0-9a-f-]{36}$/.test(tenant)) {
  console.error("uso: --tenant <uuid> [--seco]");
  process.exit(2);
}
// Aqui só se LÊ do R2: o driver de storage não pode desviar para o SharePoint.
delete process.env.STORAGE_SHAREPOINT_TENANTS;

async function main() {
  const linhas = await adminSql()<{ chave: string }[]>`select fn_chaves_foto_em_uso() as chave`;
  const chaves = linhas.map((l) => l.chave).filter((k) => k.startsWith(`${tenant}/`));
  const r2 = criarStorage({});
  let copiadas = 0;
  let jaTinha = 0;
  let semOrigem = 0;
  let falhas = 0;
  for (const k of chaves) {
    for (const bucket of BUCKETS) {
      const rel = `${bucket}/${k}`;
      try {
        if (await spLink(rel)) {
          jaTinha += 1;
          break;
        }
        const { data } = await r2.from(bucket).createSignedUrl(k, 300);
        const res = data ? await fetch(data.signedUrl) : null;
        if (!res?.ok) continue; // não está neste bucket
        if (!seco) {
          await spEnviar(rel, new Uint8Array(await res.arrayBuffer()), {
            contentType: res.headers.get("content-type") ?? "application/octet-stream",
            substituir: false,
          });
        }
        copiadas += 1;
        break;
      } catch (e) {
        falhas += 1;
        console.error(`falhou ${rel}: ${e instanceof Error ? e.message : "erro"}`);
        break;
      }
    }
  }
  semOrigem = chaves.length - copiadas - jaTinha - falhas;
  console.log(JSON.stringify({ chaves: chaves.length, copiadas, jaTinha, semOrigem, falhas, seco }));
  process.exit(falhas > 0 ? 1 : 0);
}
void main();
