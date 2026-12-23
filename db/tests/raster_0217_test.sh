#!/usr/bin/env bash
# db/tests/raster_0217_test.sh — testa a migration 0217 (funções da extensão postgis_raster fechadas para anon)
# em banco descartável (est_0217_a). Não toca em outro banco.
#
#   docker run --rm --network <rede-docker-do-seu-postgres> -v "$PWD":/repo -w /repo postgis/postgis:17-3.5 \
#     bash db/tests/raster_0217_test.sh postgresql://postgres:testpw@pg:5432
#
# O argumento é a URL do servidor SEM nome de banco, com um superusuário. Precisa de `psql` no PATH.
# Código de saída 0 = todos os casos passaram.
#
# Dois casos, no mesmo banco:
#   1. papel comum (sem superusuário, fora do papel dono das funções): a 0217 termina com código 0, avisa, e `anon`
#      CONTINUA executando (não finge fechar). É o banco hospedado em que o fornecedor é dono da extensão.
#   2. superusuário: fecha tudo (anon 0 funções, authenticated todas). É o servidor próprio, o local e o CI.

set -uo pipefail

SERVIDOR="${1:-}"
if [ -z "$SERVIDOR" ]; then
  echo "uso: db/tests/raster_0217_test.sh <postgresql://usuario:senha@host:porta>" >&2
  exit 2
fi

cd "$(dirname "$0")/../.."
TMP=$(mktemp -d)
FALHAS=0
A="$SERVIDOR/est_0217_a"
MIG=db/migrations/0217_raster_fechar_anon.sql

cleanup() {
  psql "$SERVIDOR/postgres" -X -q -c "drop database if exists est_0217_a" >/dev/null 2>&1
  psql "$SERVIDOR/postgres" -X -q -c "drop role if exists r0217_comum" >/dev/null 2>&1
  rm -rf "$TMP"
}
trap cleanup EXIT

q() { psql "$1" -X -tA -v ON_ERROR_STOP=1 -c "$2"; }
ok() { # nome, esperado, obtido
  if [ "$2" = "$3" ]; then echo "PASS $1"; else echo "FAIL $1 (esperado '$2', obtido '$3')"; FALHAS=$((FALHAS + 1)); fi
}

CONTA="select count(*)::text || '/' || count(*) filter (where has_function_privilege('anon', p.oid, 'execute'))::text || '/' || count(*) filter (where has_function_privilege('authenticated', p.oid, 'execute'))::text
  from pg_proc p join pg_depend d on d.objid = p.oid and d.classid = 'pg_proc'::regclass and d.deptype = 'e'
  join pg_extension e on e.oid = d.refobjid and e.extname = 'postgis_raster'"

psql "$SERVIDOR/postgres" -X -q -v ON_ERROR_STOP=1 -c "drop database if exists est_0217_a" -c "create database est_0217_a" || exit 1
psql "$SERVIDOR/postgres" -X -q -c "drop role if exists r0217_comum" >/dev/null 2>&1
psql "$A" -X -q -v ON_ERROR_STOP=1 <<'SQL' || { echo "FAIL preparar o banco"; exit 1; }
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
end $$;
create extension if not exists postgis;
create extension if not exists postgis_raster;
create role r0217_comum login nosuperuser;
grant create on database est_0217_a to r0217_comum;
SQL

TOTAL=$(q "$A" "select split_part(($CONTA), '/', 1)")
ok "a extensão tem funções (base do teste)" "sim" "$([ "${TOTAL:-0}" -gt 0 ] && echo sim || echo nao)"
ok "antes: anon executa todas" "$TOTAL" "$(q "$A" "select split_part(($CONTA), '/', 2)")"

# Caso 1: papel comum, não superusuário e fora do papel dono.
psql "$A" -X -v ON_ERROR_STOP=1 -c "set role r0217_comum" -f "$MIG" > "$TMP/comum.out" 2>&1
ok "papel comum: a migration termina com código 0" "0" "$?"
ok "papel comum: emite o aviso" "sim" "$(grep -q 'WARNING:  0217' "$TMP/comum.out" && echo sim || echo nao)"
ok "papel comum: anon continua executando (não finge fechar)" "$TOTAL" "$(q "$A" "select split_part(($CONTA), '/', 2)")"

# Caso 2: superusuário fecha tudo.
psql "$A" -X -v ON_ERROR_STOP=1 -f "$MIG" > "$TMP/super.out" 2>&1
ok "superusuário: a migration termina com código 0" "0" "$?"
ok "superusuário: anon 0 e authenticated todas" "$TOTAL/0/$TOTAL" "$(q "$A" "$CONTA")"
psql "$A" -X -v ON_ERROR_STOP=1 -f "$MIG" > "$TMP/super2.out" 2>&1
ok "superusuário: repetir não muda nada" "$TOTAL/0/$TOTAL" "$(q "$A" "$CONTA")"

if [ "$FALHAS" -gt 0 ]; then echo "raster_0217_test: $FALHAS falha(s)"; exit 1; fi
echo "raster_0217_test: todos os casos passaram"
