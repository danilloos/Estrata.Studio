#!/usr/bin/env bash
# db/tests/copia_conferir_test.sh — testa db/tools/copia-conferir.sh (restauração + conferência da
# cópia diária) e a regra de retenção de db/tools/copia-retencao.sh, contra um Postgres local
# descartável. Usa só o banco `copia_agente` e os bancos `copia_agente_*`, que cria e apaga.
#
#   docker run --rm --network <rede-do-seu-postgres> \
#     -v "$PWD":/repo:ro -w /repo postgis/postgis:17-3.5 \
#     bash db/tests/copia_conferir_test.sh postgresql://postgres:testpw@<host>:5432
#
# (no ambiente do mantenedor: --network pavicycle_default e host pavicycle_pg.)
# O argumento é a URL do servidor SEM nome de banco. Precisa de psql, pg_dump e pg_restore 17.
# Código de saída 0 = todos os cenários passaram.
set -uo pipefail

SERVIDOR="${1:-}"
if [ -z "$SERVIDOR" ]; then
  echo "uso: db/tests/copia_conferir_test.sh <postgresql://usuario:senha@host:porta>" >&2
  exit 2
fi

cd "$(dirname "$0")/../.."
REPO=$(pwd)
ORIGEM=copia_agente
TMP=$(mktemp -d)
FALHAS=0

apagar_bancos() {
  local b
  for b in $(psql "$SERVIDOR/postgres" -X -tA -c "select datname from pg_database where datname like 'copia\_agente%'"); do
    psql "$SERVIDOR/postgres" -X -q -c "drop database if exists $b with (force)" >/dev/null 2>&1
  done
  # papéis criados pela conferência (ela cria os que o dump cita)
  psql "$SERVIDOR/postgres" -X -q -c "drop role if exists copia_agente_papel" >/dev/null 2>&1
}
cleanup() { apagar_bancos; rm -rf "$TMP"; }
trap cleanup EXIT

ok() { echo "  ok   - $1"; }
falha() { echo "  FALHA - $1"; FALHAS=$((FALHAS + 1)); }
espera_rc() { # $1 = descrição, $2 = código obtido, $3 = esperado (0 ou "!0")
  if [ "$3" = "0" ] && [ "$2" -eq 0 ]; then ok "$1"
  elif [ "$3" = "!0" ] && [ "$2" -ne 0 ]; then ok "$1"
  else falha "$1 (código $2, esperado $3)"; fi
}
contem() { if printf '%s' "$2" | grep -qF -- "$3"; then ok "$1"; else falha "$1 (faltou '$3' em: $2)"; fi; }

CONFERIR=db/tools/copia-conferir.sh
RETENCAO=db/tools/copia-retencao.sh

[ -f "$CONFERIR" ] || { echo "FALHA - $CONFERIR não existe"; exit 1; }

# --- Origem: banco migrado de verdade, mais uma tabela-sentinela com dados.
apagar_bancos
psql "$SERVIDOR/postgres" -X -q -v ON_ERROR_STOP=1 -c "create database $ORIGEM template template_postgis" >/dev/null 2>&1 \
  || psql "$SERVIDOR/postgres" -X -q -v ON_ERROR_STOP=1 -c "create database $ORIGEM"
bash db/tools/migrate.sh "$SERVIDOR/$ORIGEM" >/dev/null 2>"$TMP/migrate.err" || { echo "FALHA - migrate.sh: $(tail -3 "$TMP/migrate.err")"; exit 1; }
psql "$SERVIDOR/$ORIGEM" -X -q -v ON_ERROR_STOP=1 <<'SQL'
create table public.copia_sentinela (id int primary key, nota text);
insert into public.copia_sentinela values (1, 'fictício um'), (2, 'fictício dois');
create table public.copia_vazia (id int);
create role copia_agente_papel nologin;
grant select on public.copia_sentinela to copia_agente_papel;
SQL
pg_dump "$SERVIDOR/$ORIGEM" --format=custom --no-owner --file="$TMP/boa.dump" || { echo "FALHA - pg_dump da origem"; exit 1; }
ULTIMA=$(psql "$SERVIDOR/$ORIGEM" -X -tA -c "select max(version) from supabase_migrations.schema_migrations")
QTD=$(psql "$SERVIDOR/$ORIGEM" -X -tA -c "select count(*) from supabase_migrations.schema_migrations")
echo "origem pronta: $QTD migrations registradas, última $ULTIMA"

# O papel que o dump cita some do servidor antes da restauração: a conferência tem de criá-lo sozinha.
psql "$SERVIDOR/postgres" -X -q -c "revoke all on all tables in schema public from copia_agente_papel" >/dev/null 2>&1 || true
psql "$SERVIDOR/$ORIGEM" -X -q -c "revoke all on public.copia_sentinela from copia_agente_papel; drop role copia_agente_papel" >/dev/null 2>&1 || true

export COPIA_TABELAS_CHAVE="public.copia_sentinela"

echo "(1) cópia boa: restaura e confere"
SAIDA=$(bash "$CONFERIR" "$TMP/boa.dump" "$SERVIDOR" 2>&1); RC=$?
espera_rc "cópia boa passa" "$RC" 0
contem "diz que as migrations conferem" "$SAIDA" "migrations"
contem "diz que a tabela-chave tem dados" "$SAIDA" "public.copia_sentinela"
if printf '%s' "$SAIDA" | grep -q 'fictício'; then falha "a saída não pode mostrar conteúdo das tabelas"; else ok "a saída não mostra conteúdo das tabelas"; fi
SOBRA=$(psql "$SERVIDOR/postgres" -X -tA -c "select count(*) from pg_database where datname like 'copia\_agente\_%' or datname like 'copia\_conferencia%'")
espera_rc "apaga o banco temporário ao fim" "$([ "$SOBRA" = "0" ] && echo 0 || echo 1)" 0

echo "(2) tabela-chave sem linhas reprova"
COPIA_TABELAS_CHAVE="public.copia_vazia" SAIDA=$(bash "$CONFERIR" "$TMP/boa.dump" "$SERVIDOR" 2>&1); RC=$?
espera_rc "tabela vazia reprova" "$RC" '!0'
contem "aponta a tabela vazia" "$SAIDA" "copia_vazia"

echo "(3) tabela-chave inexistente reprova"
COPIA_TABELAS_CHAVE="public.nao_existe" SAIDA=$(bash "$CONFERIR" "$TMP/boa.dump" "$SERVIDOR" 2>&1); RC=$?
espera_rc "tabela inexistente reprova" "$RC" '!0'

echo "(4) tabelas-chave padrão (tenant etc.) vazias no banco migrado reprovam"
unset COPIA_TABELAS_CHAVE
SAIDA=$(bash "$CONFERIR" "$TMP/boa.dump" "$SERVIDOR" 2>&1); RC=$?
espera_rc "padrão exige dados em public.tenant" "$RC" '!0'
export COPIA_TABELAS_CHAVE="public.copia_sentinela"

echo "(5) migrations registradas a menos que na origem reprovam"
export COPIA_MIGRATIONS_MINIMAS=$((QTD + 5))
SAIDA=$(bash "$CONFERIR" "$TMP/boa.dump" "$SERVIDOR" 2>&1); RC=$?
espera_rc "menos migrations que o esperado reprova" "$RC" '!0'
export COPIA_MIGRATIONS_MINIMAS="$QTD"
SAIDA=$(bash "$CONFERIR" "$TMP/boa.dump" "$SERVIDOR" 2>&1); RC=$?
espera_rc "exatamente as esperadas passa" "$RC" 0

unset COPIA_MIGRATIONS_MINIMAS
echo "(6) sem registro de migrations reprova"
psql "$SERVIDOR/$ORIGEM" -X -q -c "alter schema supabase_migrations rename to sm_off" >/dev/null
pg_dump "$SERVIDOR/$ORIGEM" --format=custom --no-owner --file="$TMP/sem_registro.dump"
psql "$SERVIDOR/$ORIGEM" -X -q -c "alter schema sm_off rename to supabase_migrations" >/dev/null
SAIDA=$(bash "$CONFERIR" "$TMP/sem_registro.dump" "$SERVIDOR" 2>&1); RC=$?
espera_rc "dump sem registro reprova" "$RC" '!0'
contem "diz que falta o registro" "$SAIDA" "schema_migrations"

echo "(7) arquivo corrompido ou ausente reprova"
head -c 2000 "$TMP/boa.dump" > "$TMP/cortado.dump"
SAIDA=$(bash "$CONFERIR" "$TMP/cortado.dump" "$SERVIDOR" 2>&1); RC=$?
espera_rc "dump cortado reprova" "$RC" '!0'
SAIDA=$(bash "$CONFERIR" "$TMP/nao_existe.dump" "$SERVIDOR" 2>&1); RC=$?
espera_rc "arquivo ausente reprova" "$RC" '!0'
SAIDA=$(bash "$CONFERIR" 2>&1); RC=$?
espera_rc "sem argumentos: uso e código 2" "$RC" '!0'

echo "(8) retenção: lista o que vence, só no prefixo próprio, e nunca zera o conjunto"
HOJE=20261215
P=estrata/db-backups
CHAVES=$(printf '%s\n' \
  "$P/2026/11/estrata-copia-20261120-042300.dump.age" \
  "$P/2026/11/estrata-copia-20261129-042300.dump.age" \
  "$P/2026/11/estrata-copia-20261130-042300.dump.age" \
  "$P/2026/12/estrata-copia-20261201-042300.dump.age" \
  "$P/2026/12/estrata-copia-20261213-042300.dump.age" \
  "$P/2026/12/estrata-copia-20261214-042300.dump.age" \
  "$P/2026/12/estrata-copia-20261215-042300.dump.age" \
  "$P/2026/12/outro-arquivo.txt" \
  "db-backups/2026/10/estrata-copia-20261001-042300.dump.age" \
  "db-backups/2026/11/pavicycle-backup-20261101-031700.dump.age" \
  "db-backups/2026/11/estrata-copia-20261101-042300.dump.age" \
  "outro/$P/2026/10/estrata-copia-20261001-042300.dump.age" \
  "estrata/db-backups-velho/2026/10/estrata-copia-20261001-042300.dump.age" \
  "estrata/outra-pasta/estrata-copia-20261001-042300.dump.age")
VENCIDOS=$(printf '%s\n' "$CHAVES" | bash "$RETENCAO" --vencidos 15 "$HOJE" 2>&1); RC=$?
espera_rc "retenção roda" "$RC" 0
contem "20261120 vence" "$VENCIDOS" "$P/2026/11/estrata-copia-20261120-042300.dump.age"
contem "20261129 vence (16 dias)" "$VENCIDOS" "$P/2026/11/estrata-copia-20261129-042300.dump.age"
if printf '%s' "$VENCIDOS" | grep -qE '20261130|20261201|20261213|20261214|20261215'; then falha "não pode vencer cópia com até 15 dias"; else ok "cópias com até 15 dias ficam (inclusive a de 15 dias exatos)"; fi
if printf '%s' "$VENCIDOS" | grep -q 'outro-arquivo'; then falha "só apaga nomes do padrão estrata-copia-*.dump.age"; else ok "ignora nomes fora do padrão"; fi
FORA=$(printf '%s\n' "$VENCIDOS" | grep -vE "^$P/" | grep . || true)
if [ -z "$FORA" ]; then ok "objeto fora do prefixo próprio é ignorado mesmo se listado (db-backups/, outro/..., prefixo parecido, outra pasta)"; else falha "apagaria fora do prefixo: $FORA"; fi
if printf '%s' "$VENCIDOS" | grep -q 'pavicycle-backup'; then falha "tocou na cópia antiga"; else ok "não toca na cópia antiga (db-backups/ sem estrata/)"; fi
SO_FORA=$(printf '%s\n' "db-backups/2026/10/estrata-copia-20261001-042300.dump.age" "db-backups/2026/10/estrata-copia-20261002-042300.dump.age" "db-backups/2026/10/estrata-copia-20261003-042300.dump.age" "db-backups/2026/10/estrata-copia-20261004-042300.dump.age" "db-backups/2026/10/estrata-copia-20261005-042300.dump.age" | bash "$RETENCAO" --vencidos 15 "$HOJE" 2>&1); RC=$?
if [ -z "$SO_FORA" ] && [ "$RC" -eq 0 ]; then ok "lista só com objetos fora do prefixo: nada a apagar"; else falha "apagaria objeto do prefixo antigo: [$SO_FORA]"; fi
TODAS_VELHAS=$(printf '%s\n' "$P/2026/10/estrata-copia-20261001-042300.dump.age" "$P/2026/10/estrata-copia-20261002-042300.dump.age" "$P/2026/10/estrata-copia-20261003-042300.dump.age" | bash "$RETENCAO" --vencidos 15 "$HOJE" 2>&1); RC=$?
if [ -z "$TODAS_VELHAS" ] && [ "$RC" -eq 0 ]; then ok "mantém as 3 mais recentes mesmo vencidas (nunca zera o armazenamento)"; else falha "deveria manter as 3 mais recentes: [$TODAS_VELHAS] rc=$RC"; fi
OBJ_FORA_NAO_CONTA=$(printf '%s\n' "$P/2026/10/estrata-copia-20261001-042300.dump.age" "db-backups/2026/12/estrata-copia-20261214-042300.dump.age" "db-backups/2026/12/estrata-copia-20261215-042300.dump.age" "db-backups/2026/12/estrata-copia-20261213-042300.dump.age" | bash "$RETENCAO" --vencidos 15 "$HOJE" 2>&1)
if [ -z "$OBJ_FORA_NAO_CONTA" ]; then ok "objetos fora do prefixo não contam entre as 3 mais recentes"; else falha "contou objeto de fora: [$OBJ_FORA_NAO_CONTA]"; fi

echo
if [ "$FALHAS" -eq 0 ]; then echo "copia_conferir_test: todos os cenários passaram."; else echo "copia_conferir_test: $FALHAS verificação(ões) falharam."; fi
exit "$FALHAS"
