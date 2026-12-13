#!/bin/sh
# Cria o bucket único do produto no armazenamento S3 (SeaweedFS). Roda no contêiner `arquivos_init`.
# Usa só curl com assinatura SigV4: serve para qualquer armazenamento compatível com S3. Repetir não faz mal.
set -eu

url="$S3_ENDPOINT/$S3_BUCKET"
assinar="aws:amz:us-east-1:s3"

for i in 1 2 3 4 5 6 7 8 9 10; do
  codigo=$(curl -s -o /dev/null -w '%{http_code}' --aws-sigv4 "$assinar" --user "$S3_KEY:$S3_SECRET" -X PUT "$url" || true)
  # 200: criado. 409: já existe (BucketAlreadyOwnedByYou).
  case "$codigo" in
    200 | 409)
      echo "arquivos_init: bucket $S3_BUCKET pronto (HTTP $codigo)"
      exit 0
      ;;
  esac
  echo "arquivos_init: tentativa $i, HTTP $codigo; aguardando"
  sleep 2
done
echo "arquivos_init: ERRO: não consegui criar o bucket $S3_BUCKET em $S3_ENDPOINT" >&2
exit 1
