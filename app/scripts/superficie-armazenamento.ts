// Armazenamento do comando da superfície: o MESMO bucket S3 compatível (R2) das fotos e anexos, com as mesmas variáveis
// `STORAGE_S3_*` de `lib/neon/storage.ts`. Não importa esse módulo: ele traz `server-only` e o roteamento do SharePoint por cliente,
// que não valem para o original comprimido. A chave vem do banco (`superficies/<cliente>/<superficie>/<sha256>.xml.gz`), então o
// original de cada cliente fica numa pasta própria. O objeto é privado (sem ACL, sem URL pública); só o servidor lê, com URL assinada.
//
// Integridade: o PUT leva o resumo sha256 do corpo (`x-amz-checksum-sha256`, base64) e `If-None-Match: *` (não sobrescreve objeto
// que já existe); o HEAD pede `x-amz-checksum-mode: ENABLED` e devolve o resumo guardado. Quem chama compara tamanho e resumo.
// Erro HTTP 429 e 5xx sobe com `code` "HTTP_<status>", que o comando repete (3 vezes); os outros status não são repetidos.
import { readFile } from "node:fs/promises";
import { AwsClient } from "aws4fetch";
import type { Armazenamento } from "./superficie-comando";

const erroHttp = (operacao: string, status: number) => Object.assign(new Error(`${operacao} falhou (${status})`), { code: `HTTP_${status}` });

export function abrirArmazenamentoS3(env: NodeJS.ProcessEnv = process.env): Armazenamento {
  const endpoint = env.STORAGE_S3_ENDPOINT;
  const bucket = env.STORAGE_S3_BUCKET;
  const accessKeyId = env.STORAGE_S3_ACCESS_KEY_ID;
  const secretAccessKey = env.STORAGE_S3_SECRET_ACCESS_KEY;
  if (!endpoint || !bucket || !accessKeyId || !secretAccessKey) throw new Error("faltam STORAGE_S3_ENDPOINT, STORAGE_S3_BUCKET, STORAGE_S3_ACCESS_KEY_ID ou STORAGE_S3_SECRET_ACCESS_KEY");
  const cliente = new AwsClient({ accessKeyId, secretAccessKey, service: "s3", region: env.STORAGE_S3_REGION || "auto", retries: 0 }); // sem repetição própria do aws4fetch: a regra de 3 tentativas (1/4/16 s) é do comando
  const url = (chave: string) => `${endpoint.replace(/\/+$/, "")}/${bucket}/${chave.split("/").map(encodeURIComponent).join("/")}`;
  // O arquivo comprimido cabe na memória (original de 250 MB dá algumas dezenas de MB). Assina e chama `fetch(url, init)` com o
  // corpo em memória para o Content-Length seguir no pedido: sem ele o R2 recusa (411), como em `lib/neon/storage.ts`.
  const enviarCorpo = async (chave: string, corpo: Uint8Array, sha256Base64: string) => {
    const assinado = await cliente.sign(url(chave), {
      method: "PUT",
      body: corpo as BodyInit,
      headers: { "Content-Type": "application/gzip", "x-amz-checksum-sha256": sha256Base64, "If-None-Match": "*" },
    });
    const r = await fetch(assinado.url, { method: "PUT", headers: assinado.headers, body: corpo as BodyInit });
    // 412: o objeto apareceu entre o HEAD e o PUT. Não é erro: o HEAD que vem depois confere tamanho e resumo dele.
    if (!r.ok && r.status !== 412) throw erroHttp("PUT", r.status);
  };
  return {
    async cabecalho(chave) {
      const r = await cliente.fetch(url(chave), { method: "HEAD", headers: { "x-amz-checksum-mode": "ENABLED" } });
      if (r.status === 404) return null;
      if (!r.ok) throw erroHttp("HEAD", r.status);
      return { tamanho: Number(r.headers.get("content-length")), sha256Base64: r.headers.get("x-amz-checksum-sha256") };
    },
    async enviar(chave, caminho, sha256Base64) {
      await enviarCorpo(chave, await readFile(caminho), sha256Base64);
    },
    enviarBytes: (chave, bytes, sha256Base64) => enviarCorpo(chave, bytes, sha256Base64),
  };
}
