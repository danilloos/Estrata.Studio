// Armazenamento do comando da superfície: o MESMO bucket S3 compatível (R2) das fotos e anexos, com as mesmas variáveis
// `STORAGE_S3_*` de `lib/neon/storage.ts`. Não importa esse módulo: ele traz `server-only` e o roteamento do SharePoint por cliente,
// que não valem para o original comprimido. A chave vem do banco (`superficies/<cliente>/<superficie>/<sha256>.xml.gz`), então o
// original de cada cliente fica numa pasta própria. O objeto é privado (sem ACL, sem URL pública); só o servidor lê, com URL assinada.
import { readFile } from "node:fs/promises";
import { AwsClient } from "aws4fetch";
import type { Armazenamento } from "./superficie-comando";

export function abrirArmazenamentoS3(env: NodeJS.ProcessEnv = process.env): Armazenamento {
  const endpoint = env.STORAGE_S3_ENDPOINT;
  const bucket = env.STORAGE_S3_BUCKET;
  const accessKeyId = env.STORAGE_S3_ACCESS_KEY_ID;
  const secretAccessKey = env.STORAGE_S3_SECRET_ACCESS_KEY;
  if (!endpoint || !bucket || !accessKeyId || !secretAccessKey) throw new Error("faltam STORAGE_S3_ENDPOINT, STORAGE_S3_BUCKET, STORAGE_S3_ACCESS_KEY_ID ou STORAGE_S3_SECRET_ACCESS_KEY");
  const cliente = new AwsClient({ accessKeyId, secretAccessKey, service: "s3", region: env.STORAGE_S3_REGION || "auto" });
  const url = (chave: string) => `${endpoint.replace(/\/+$/, "")}/${bucket}/${chave.split("/").map(encodeURIComponent).join("/")}`;
  return {
    async tamanho(chave) {
      const r = await cliente.fetch(url(chave), { method: "HEAD" });
      if (r.status === 404) return null;
      if (!r.ok) throw new Error(`HEAD falhou (${r.status})`);
      return Number(r.headers.get("content-length"));
    },
    async enviar(chave, caminho) {
      // O arquivo comprimido cabe na memória (original de 250 MB dá algumas dezenas de MB). Assina e chama `fetch(url, init)` com o
      // corpo em memória para o Content-Length seguir no pedido: sem ele o R2 recusa (411), como em `lib/neon/storage.ts`.
      const corpo = await readFile(caminho);
      const assinado = await cliente.sign(url(chave), { method: "PUT", body: corpo, headers: { "Content-Type": "application/gzip" } });
      const r = await fetch(assinado.url, { method: "PUT", headers: assinado.headers, body: corpo });
      if (!r.ok) throw new Error(`PUT falhou (${r.status})`);
    },
  };
}
