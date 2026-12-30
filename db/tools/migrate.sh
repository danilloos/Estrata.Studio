#!/usr/bin/env bash
# db/tools/migrate.sh — aplica o shim de plataforma + as migrations PENDENTES
# num Postgres qualquer (Neon, PostGIS vanilla, container local).
#
#   db/tools/migrate.sh "postgresql://user:pass@host/db"
#   DATABASE_URL=... db/tools/migrate.sh
#   db/tools/migrate.sh --dry-run "postgresql://user:pass@host/db"   # só mostra o que faria
#
# O que faz, nesta ordem:
#   1. Confere a pasta de migrations (sem tocar no banco): arquivos NNNN_nome.sql,
#      sem versão repetida; a base é 0001; as seguintes começam em 0176 e seguem
#      sem lacuna. Versões 0002..0175 são a faixa reservada pela numeração anterior
#      e abortam sempre.
#   2. `db/bootstrap/00_plataforma_shim.sql` (idempotente): papéis, schemas
#      auth/storage/extensions, auth.uid()/jwt()/role(), storage.*.
#   3. Garante `supabase_migrations.schema_migrations` (registro das migrations
#      aplicadas; versão no formato `NNNN`).
#   4. Compara cada arquivo (versão E nome) com o registro, antes de aplicar qualquer um:
#        - mesma versão e mesmo nome: já aplicada, pula;
#        - versão registrada com OUTRO nome: aborta citando os dois nomes, sem aplicar
#          nada. Única exceção: a versão 0001 num banco que tem o registro completo da
#          numeração anterior (as versões 0001..0175; 0094 e 0156 nunca existiram
#          naquela numeração e não são exigidas). Nesse caso a base é considerada
#          aplicada (o banco já tem o esquema dela) e o script segue;
#        - versão não registrada: pendente.
#   5. Aplica as pendentes em ordem; cada uma aplica E registra na MESMA transação
#      (`psql -1`). Falhou → nada daquela migration fica no banco e o script para (exit ≠ 0).
#
#   6. Se aplicou pelo menos uma migration: `notify pgrst, 'reload schema'` (o serviço de dados recarrega o esquema).
#
# --dry-run: não aplica o shim, não cria o registro, não aplica migration; só lê
# o banco e imprime o que seria feito.
# MIGRACOES_DIR (opcional): outra pasta de migrations (usado pelos testes).
#
# Requer `psql` no PATH (17 de preferência; 16 funciona para arquivos .sql).
set -euo pipefail

DRY=0
DB_URL="${DATABASE_URL:-}"
for arg in "$@"; do
  case "$arg" in
    --dry-run) DRY=1 ;;
    *) DB_URL="$arg" ;;
  esac
done
if [ -z "$DB_URL" ]; then
  echo "uso: db/tools/migrate.sh [--dry-run] <postgresql://...>  (ou DATABASE_URL no ambiente)" >&2
  exit 2
fi

cd "$(dirname "$0")/../.."
MIGRACOES="${MIGRACOES_DIR:-db/migrations}"

abortar() {
  echo "migrate: ERRO: $*" >&2
  exit 1
}

# 1. Confere a pasta (nenhum acesso ao banco).
shopt -s nullglob
ARQUIVOS=("$MIGRACOES"/[0-9][0-9][0-9][0-9]_*.sql)
shopt -u nullglob
[ "${#ARQUIVOS[@]}" -gt 0 ] || abortar "nenhuma migration em $MIGRACOES"

anterior=""
for f in "${ARQUIVOS[@]}"; do
  base=$(basename "$f" .sql)
  ver=${base%%_*}
  n=$((10#$ver))
  if [ -z "$anterior" ]; then
    [ "$n" -eq 1 ] || abortar "a primeira migration deve ser 0001 (a base); encontrei $base"
  else
    ant=$((10#$anterior))
    [ "$n" -ne "$ant" ] || abortar "versão $ver duplicada na pasta (mais de um arquivo ${ver}_*)"
    if [ "$n" -ge 2 ] && [ "$n" -le 175 ]; then
      abortar "$base está na faixa reservada pela numeração anterior (versões 0002 a 0175); use 0176 em diante"
    fi
    esperado=$((ant + 1))
    [ "$ant" -ne 1 ] || esperado=176
    [ "$n" -eq "$esperado" ] || abortar "lacuna na numeração: depois de $anterior esperava $(printf '%04d' "$esperado"), encontrei $ver"
  fi
  anterior=$ver
done

# 2 e 3. Shim e registro (no dry-run, só lê).
if [ "$DRY" -eq 0 ]; then
  psql "$DB_URL" -X -q -v ON_ERROR_STOP=1 -f db/bootstrap/00_plataforma_shim.sql

  psql "$DB_URL" -X -q -v ON_ERROR_STOP=1 <<'SQL'
create schema if not exists supabase_migrations;
create table if not exists supabase_migrations.schema_migrations (
  version    text primary key,
  statements text[],
  name       text
);
SQL
  TEM_REGISTRO=1
else
  echo "migrate: dry-run: nada será aplicado nem gravado."
  TEM_REGISTRO=$(psql "$DB_URL" -X -tA -v ON_ERROR_STOP=1 \
    -c "select (to_regclass('supabase_migrations.schema_migrations') is not null)::int")
fi

if [ "$TEM_REGISTRO" = "1" ]; then
  REGISTRO=$(psql "$DB_URL" -X -tA -F ' ' -v ON_ERROR_STOP=1 \
    -c "select version, coalesce(name, '') from supabase_migrations.schema_migrations order by version")
  # Quantas versões da numeração anterior FALTAM no registro. Aquela numeração foi de
  # 0001 a 0175 sem os números 0094 e 0156 (nunca existiram); os demais são exigidos.
  FALTAM_ANTIGAS=$(psql "$DB_URL" -X -tA -v ON_ERROR_STOP=1 \
    -c "select count(*) from generate_series(1, 175) g where lpad(g::text, 4, '0') not in ('0094', '0156') and not exists (select 1 from supabase_migrations.schema_migrations m where m.version = lpad(g::text, 4, '0'))")
else
  REGISTRO=""
  FALTAM_ANTIGAS=173
fi

# 4. Decide, para cada arquivo, antes de aplicar qualquer um.
PENDENTES=()
for f in "${ARQUIVOS[@]}"; do
  base=$(basename "$f" .sql)
  ver=${base%%_*}
  name=${base#*_}
  nome_registrado=$(awk -v v="$ver" '$1 == v { $1 = ""; sub(/^ /, ""); print; found = 1 } END { if (!found) print "\001" }' <<<"$REGISTRO")
  if [ "$nome_registrado" = $'\001' ]; then
    PENDENTES+=("$f")
  elif [ "$nome_registrado" = "$name" ]; then
    continue
  elif [ "$ver" = "0001" ] && [ "$FALTAM_ANTIGAS" -eq 0 ]; then
    echo "migrate: base considerada aplicada: as versões 0001 a 0175 estão registradas (numeração anterior; 0001 consta como '$nome_registrado')."
  else
    abortar "versão $ver registrada como '$nome_registrado' no banco, mas o arquivo é '$name' ($base.sql). Nada foi aplicado."
  fi
done

# 5. Aplica as pendentes.
n=0
for f in "${PENDENTES[@]+"${PENDENTES[@]}"}"; do
  base=$(basename "$f" .sql)
  ver=${base%%_*}
  name=${base#*_}
  if [ "$DRY" -eq 1 ]; then
    echo "→ $base (dry-run: seria aplicada)"
  else
    echo "→ $base"
    psql "$DB_URL" -X -q -v ON_ERROR_STOP=1 -1 \
      -f "$f" \
      -c "insert into supabase_migrations.schema_migrations (version, name) values ('$ver', '$name')"
  fi
  n=$((n + 1))
done

if [ "$DRY" -eq 1 ]; then
  echo "migrate: dry-run: $n migration(s) seriam aplicada(s)."
else
  # O serviço de dados (PostgREST) guarda o esquema em memória; função ou tabela nova some dele até recarregar.
  # Quem escuta o canal `pgrst` recarrega ao receber isto; sem ouvinte (Neon, banco de teste) é inofensivo.
  if [ "$n" -gt 0 ]; then
    psql "$DB_URL" -X -q -v ON_ERROR_STOP=1 -c "notify pgrst, 'reload schema'"
    echo "migrate: avisou o serviço de dados para recarregar o esquema (notify pgrst)."
  fi
  echo "migrate: $n migration(s) aplicada(s); última registrada: $(psql "$DB_URL" -X -tA -c "select max(version) from supabase_migrations.schema_migrations")"
fi
