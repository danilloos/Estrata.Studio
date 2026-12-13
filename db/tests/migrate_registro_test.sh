#!/usr/bin/env bash
# db/tests/migrate_registro_test.sh — testa o registro e as travas do db/tools/migrate.sh
# em bancos descartáveis (prefixo est_f2e_). Não toca em outro banco.
#
#   docker run --rm --network <rede-docker-do-seu-postgres> \
#     -v "$PWD":/repo -w /repo postgis/postgis:17-3.5 \
#     db/tests/migrate_registro_test.sh postgresql://postgres:testpw@pg:5432
#
# O argumento é a URL do servidor SEM nome de banco. Precisa de `psql` no PATH.
# Código de saída 0 = todos os cenários passaram.
set -uo pipefail

SERVIDOR="${1:-}"
if [ -z "$SERVIDOR" ]; then
  echo "uso: db/tests/migrate_registro_test.sh <postgresql://usuario:senha@host:porta>" >&2
  exit 2
fi

cd "$(dirname "$0")/../.."
REPO=$(pwd)
MIGRATE=db/tools/migrate.sh
PFX=est_f2e_
TMP=$(mktemp -d)
FALHAS=0
SAIDA=""
RC=0

cleanup() {
  local b
  for b in $(psql "$SERVIDOR/postgres" -X -tA -c "select datname from pg_database where datname like 'est\_f2e\_%'"); do
    psql "$SERVIDOR/postgres" -X -q -c "drop database if exists $b" >/dev/null 2>&1
  done
  rm -rf "$TMP"
}
trap cleanup EXIT

novo_banco() { # $1 = sufixo
  local b="${PFX}$1"
  psql "$SERVIDOR/postgres" -X -q -c "drop database if exists $b" >/dev/null
  psql "$SERVIDOR/postgres" -X -q -c "create database $b template template_postgis" >/dev/null 2>&1 \
    || psql "$SERVIDOR/postgres" -X -q -c "create database $b" >/dev/null
  echo "$b"
}

sql() { psql "$SERVIDOR/$1" -X -tA -v ON_ERROR_STOP=1 -c "$2"; }

migrar() { # $1 = banco, $2 = pasta de migrations, demais = argumentos extras
  local b="$1" dir="$2"
  shift 2
  SAIDA=$(MIGRACOES_DIR="$dir" bash "$MIGRATE" "$SERVIDOR/$b" "$@" 2>&1)
  RC=$?
}

pasta() { # $1 = nome; cria pasta temporária só com a base (link) e imprime o caminho
  local d="$TMP/$1"
  mkdir -p "$d"
  ln -s "$REPO/db/migrations/0001_base.sql" "$d/0001_base.sql"
  echo "$d"
}

# Banco com a base aplicada e o registro trocado pelo da numeração antiga, no formato
# real da produção: 0000 e 0001..0175 sem 0094 e 0156 (esses dois números nunca existiram).
banco_antigo() { # $1 = sufixo
  local b
  b=$(novo_banco "$1")
  migrar "$b" "$REPO/db/migrations"
  sql "$b" "delete from supabase_migrations.schema_migrations" >/dev/null
  sql "$b" "insert into supabase_migrations.schema_migrations (version, name)
            select lpad(g::text, 4, '0'), 'antiga_' || lpad(g::text, 4, '0') from generate_series(0, 175) g where g not in (94, 156)" >/dev/null
  echo "$b"
}

confere() { # $1 = descrição, $2 = 0|1 (condição verdadeira = 0)
  if [ "$2" -eq 0 ]; then
    echo "  ok   $1"
  else
    echo "  FALHA $1"
    FALHAS=$((FALHAS + 1))
  fi
}

contem() { grep -qF -- "$1" <<<"$SAIDA"; echo $?; }

echo "== (a) banco vazio: aplica a base e registra"
B=$(novo_banco a)
migrar "$B" "$REPO/db/migrations"
confere "saída 0" $([ "$RC" -eq 0 ]; echo $?)
confere "registro tem só 0001/base" $([ "$(sql "$B" "select string_agg(version||':'||name, ',') from supabase_migrations.schema_migrations")" = "0001:base" ]; echo $?)
confere "esquema public existe" $([ "$(sql "$B" "select count(*) > 10 from information_schema.tables where table_schema='public'")" = "t" ]; echo $?)

echo "== (b) registro antigo 0001..0175: base considerada aplicada, nada roda"
B=$(banco_antigo b)
migrar "$B" "$REPO/db/migrations"
confere "saída 0" $([ "$RC" -eq 0 ]; echo $?)
confere "linha da base considerada aplicada" "$(contem 'base considerada aplicada')"
confere "0 migration(s) aplicada(s)" "$(contem '0 migration(s) aplicada(s)')"
confere "registro intacto (174 linhas, sem 'base')" $([ "$(sql "$B" "select count(*) from supabase_migrations.schema_migrations where name <> 'base'")" = "174" ]; echo $?)

echo "== (c) registro antigo + 0176_teste: aplica, registra; segunda rodada não aplica"
B=$(banco_antigo c)
D=$(pasta c)
printf 'create table public.est_f2e_teste (x int);\n' >"$D/0176_teste.sql"
migrar "$B" "$D"
confere "saída 0" $([ "$RC" -eq 0 ]; echo $?)
confere "aplicou 0176_teste" "$(contem '0176_teste')"
confere "tabela criada" $([ "$(sql "$B" "select to_regclass('public.est_f2e_teste') is not null")" = "t" ]; echo $?)
confere "registrou 0176/teste" $([ "$(sql "$B" "select name from supabase_migrations.schema_migrations where version='0176'")" = "teste" ]; echo $?)
migrar "$B" "$D"
confere "segunda rodada: saída 0" $([ "$RC" -eq 0 ]; echo $?)
confere "segunda rodada: 0 migration(s) aplicada(s)" "$(contem '0 migration(s) aplicada(s)')"

echo "== (d) arquivo 0002_x: aborta sempre (faixa reservada)"
D=$(pasta d)
printf 'create table public.est_f2e_d (x int);\n' >"$D/0002_x.sql"
for modo in antigo novo; do
  if [ "$modo" = antigo ]; then B=$(banco_antigo d1); else B=$(novo_banco d2); fi
  migrar "$B" "$D"
  confere "$modo: saída diferente de 0" $([ "$RC" -ne 0 ]; echo $?)
  confere "$modo: mensagem 'faixa reservada'" "$(contem 'faixa reservada')"
  confere "$modo: nada aplicado" $([ "$(sql "$B" "select to_regclass('public.est_f2e_d') is null")" = "t" ]; echo $?)
done

echo "== (e) versão 0176 registrada com outro nome: aborta citando os dois nomes"
B=$(banco_antigo e)
sql "$B" "insert into supabase_migrations.schema_migrations (version, name) values ('0176', 'outro_nome')" >/dev/null
D=$(pasta e)
printf 'create table public.est_f2e_e (x int);\n' >"$D/0176_teste.sql"
migrar "$B" "$D"
confere "saída diferente de 0" $([ "$RC" -ne 0 ]; echo $?)
confere "cita 'outro_nome'" "$(contem 'outro_nome')"
confere "cita 'teste'" "$(contem 'teste')"
confere "nada aplicado" $([ "$(sql "$B" "select to_regclass('public.est_f2e_e') is null")" = "t" ]; echo $?)

echo "== (f) --dry-run não aplica nada"
B=$(banco_antigo f)
D=$(pasta f)
printf 'create table public.est_f2e_f (x int);\n' >"$D/0176_teste.sql"
migrar "$B" "$D" --dry-run
confere "saída 0" $([ "$RC" -eq 0 ]; echo $?)
confere "diz 'dry-run'" "$(contem 'dry-run')"
confere "lista 0176_teste" "$(contem '0176_teste')"
confere "tabela não criada" $([ "$(sql "$B" "select to_regclass('public.est_f2e_f') is null")" = "t" ]; echo $?)
confere "0176 não registrada" $([ "$(sql "$B" "select count(*) from supabase_migrations.schema_migrations where version='0176'")" = "0" ]; echo $?)
B=$(novo_banco f2)
migrar "$B" "$REPO/db/migrations" --dry-run
confere "banco vazio: saída 0" $([ "$RC" -eq 0 ]; echo $?)
confere "banco vazio: lista 0001_base" "$(contem '0001_base')"
confere "banco vazio: nem o shim foi aplicado" $([ "$(sql "$B" "select count(*) from pg_namespace where nspname in ('auth','supabase_migrations')")" = "0" ]; echo $?)

echo "== (g) 0001 com nome antigo mas registro incompleto: aborta"
B=$(banco_antigo g)
sql "$B" "delete from supabase_migrations.schema_migrations where version = '0175'" >/dev/null
migrar "$B" "$REPO/db/migrations"
confere "saída diferente de 0" $([ "$RC" -ne 0 ]; echo $?)
confere "cita os dois nomes" $([ "$(contem 'base')" -eq 0 ] && [ "$(contem 'antiga_0001')" -eq 0 ]; echo $?)

echo "== (h) lacuna e duplicata de versão na pasta: aborta"
B=$(novo_banco h)
D=$(pasta h1)
printf 'select 1;\n' >"$D/0176_a.sql"
printf 'select 1;\n' >"$D/0178_c.sql"
migrar "$B" "$D"
confere "lacuna: saída diferente de 0" $([ "$RC" -ne 0 ]; echo $?)
confere "lacuna: mensagem 'lacuna'" "$(contem 'lacuna')"
D=$(pasta h2)
printf 'select 1;\n' >"$D/0176_a.sql"
printf 'select 1;\n' >"$D/0176_b.sql"
migrar "$B" "$D"
confere "duplicata: saída diferente de 0" $([ "$RC" -ne 0 ]; echo $?)
confere "duplicata: mensagem 'duplicad'" "$(contem 'duplicad')"
confere "nada foi aplicado no banco (sem esquema auth)" $([ "$(sql "$B" "select count(*) from pg_namespace where nspname = 'auth'")" = "0" ]; echo $?)

echo
if [ "$FALHAS" -eq 0 ]; then
  echo "migrate_registro_test: todos os cenários passaram."
  exit 0
fi
echo "migrate_registro_test: $FALHAS verificação(ões) falharam."
exit 1
