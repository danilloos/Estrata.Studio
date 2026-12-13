#!/usr/bin/env bash
# Roda dentro do contêiner `migrar` (imagem postgis): aplica o shim e as migrations do produto e ajusta os papéis.
# Idempotente: pode rodar a cada `docker compose up`.
set -euo pipefail

for v in POSTGRES_PASSWORD REST_SENHA AUTH_DB_SENHA; do
  valor="${!v:-}"
  case "$valor" in
    "" | TROQUE*)
      echo "migrar: ERRO: $v não foi definida (ainda é o valor de exemplo). Rode scripts/gerar-env.sh." >&2
      exit 1
      ;;
  esac
done

URL="postgresql://postgres:${POSTGRES_PASSWORD}@db:5432/${POSTGRES_DB}"

cd /repo
echo "migrar: aplicando o shim e as migrations do produto"
db/tools/migrate.sh "$URL"

echo "migrar: ajustando os papéis do banco"
psql "$URL" -X -q -v ON_ERROR_STOP=1 -v senha_rest="$REST_SENHA" -v senha_auth="$AUTH_DB_SENHA" -f /deploy/papeis.sql
echo "migrar: concluído"
