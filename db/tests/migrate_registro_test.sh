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
#
# As migrations reais depois da base (0176 em diante) e a próxima versão livre são lidas de
# db/migrations no início: (a) e (b) esperam exatamente essas reais no registro, e a migration
# falsa dos cenários (c), (e), (f) e (h) usa a próxima versão livre. Migration real nova não
# exige mudar este teste.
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

# Migrations reais depois da base (ex.: 0176_ver_relatorios), lidas da pasta: as expectativas
# saem daqui, então migration real nova não exige mudar este teste.
REAIS=()
for f in "$REPO"/db/migrations/[0-9][0-9][0-9][0-9]_*.sql; do
  n=$(basename "$f" .sql)
  [ "$n" = "0001_base" ] || REAIS+=("$n")
done
if [ "${#REAIS[@]}" -eq 0 ]; then
  PROXIMA=0176
else
  ultima=${REAIS[$((${#REAIS[@]} - 1))]}
  PROXIMA=$(printf '%04d' $((10#${ultima%%_*} + 1)))
fi
# Versão livre depois da PROXIMA (para a lacuna do cenário h).
DEPOIS=$(printf '%04d' $((10#$PROXIMA + 2)))
# Registro esperado de um banco novo: a base e cada migration real, em ordem ("0001:base,0176:ver_relatorios").
ESPERADO_NOVO="0001:base"
for n in "${REAIS[@]}"; do ESPERADO_NOVO+=",${n%%_*}:${n#*_}"; done
ESPERADO_REAIS="${ESPERADO_NOVO#0001:base}"
ESPERADO_REAIS="${ESPERADO_REAIS#,}"
echo "migrations reais depois da base: ${REAIS[*]:-(nenhuma)}; próxima versão livre: $PROXIMA"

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

pasta_base() { # $1 = nome; cria pasta temporária só com a base (link) e imprime o caminho
  local d="$TMP/$1"
  mkdir -p "$d"
  ln -s "$REPO/db/migrations/0001_base.sql" "$d/0001_base.sql"
  echo "$d"
}

pasta() { # $1 = nome; pasta temporária com a base e as migrations reais (links); a falsa entra em $PROXIMA
  local d n
  d=$(pasta_base "$1")
  for n in "${REAIS[@]}"; do ln -s "$REPO/db/migrations/$n.sql" "$d/$n.sql"; done
  echo "$d"
}

# Banco como o da produção montada pela numeração antiga: só o esquema da base aplicado (as
# migrations reais 0176+ ainda pendentes) e o registro trocado pelo antigo: 0000 e 0001..0175
# sem 0094 e 0156 (esses dois números nunca existiram).
banco_antigo() { # $1 = sufixo
  local b
  b=$(novo_banco "$1")
  migrar "$b" "$(pasta_base "antigo_$1")"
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

echo "== (a) banco vazio: aplica a base e as migrations reais, e registra cada uma"
B=$(novo_banco a)
migrar "$B" "$REPO/db/migrations"
confere "saída 0" $([ "$RC" -eq 0 ]; echo $?)
confere "registro = base + reais ($ESPERADO_NOVO), nada mais" $([ "$(sql "$B" "select string_agg(version||':'||name, ',' order by version) from supabase_migrations.schema_migrations")" = "$ESPERADO_NOVO" ]; echo $?)
confere "esquema public existe" $([ "$(sql "$B" "select count(*) > 10 from information_schema.tables where table_schema='public'")" = "t" ]; echo $?)

echo "== (b) registro antigo 0001..0175: base considerada aplicada, só as reais pendentes rodam"
B=$(banco_antigo b)
migrar "$B" "$REPO/db/migrations"
confere "saída 0" $([ "$RC" -eq 0 ]; echo $?)
confere "linha da base considerada aplicada" "$(contem 'base considerada aplicada')"
confere "${#REAIS[@]} migration(s) aplicada(s)" "$(contem "${#REAIS[@]} migration(s) aplicada(s)")"
for n in "${REAIS[@]}"; do confere "aplicou $n" "$(contem "$n")"; done
confere "registro antigo intacto (174 linhas antiga_*)" $([ "$(sql "$B" "select count(*) from supabase_migrations.schema_migrations where name like 'antiga\_%'")" = "174" ]; echo $?)
confere "além das antigas, só as reais registradas (${ESPERADO_REAIS:-nenhuma}), sem 'base'" $([ "$(sql "$B" "select coalesce(string_agg(version||':'||name, ',' order by version), '') from supabase_migrations.schema_migrations where name not like 'antiga\_%'")" = "$ESPERADO_REAIS" ]; echo $?)

echo "== (c) registro antigo + ${PROXIMA}_teste: aplica as reais e a falsa, registra; segunda rodada não aplica"
B=$(banco_antigo c)
D=$(pasta c)
printf 'create table public.est_f2e_teste (x int);\n' >"$D/${PROXIMA}_teste.sql"
migrar "$B" "$D"
confere "saída 0" $([ "$RC" -eq 0 ]; echo $?)
confere "aplicou ${PROXIMA}_teste" "$(contem "${PROXIMA}_teste")"
confere "$((${#REAIS[@]} + 1)) migration(s) aplicada(s)" "$(contem "$((${#REAIS[@]} + 1)) migration(s) aplicada(s)")"
confere "tabela criada" $([ "$(sql "$B" "select to_regclass('public.est_f2e_teste') is not null")" = "t" ]; echo $?)
confere "registrou ${PROXIMA}/teste" $([ "$(sql "$B" "select name from supabase_migrations.schema_migrations where version='$PROXIMA'")" = "teste" ]; echo $?)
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

echo "== (e) versão ${PROXIMA} registrada com outro nome: aborta citando os dois nomes, nada aplicado"
B=$(banco_antigo e)
sql "$B" "insert into supabase_migrations.schema_migrations (version, name) values ('$PROXIMA', 'outro_nome')" >/dev/null
D=$(pasta e)
printf 'create table public.est_f2e_e (x int);\n' >"$D/${PROXIMA}_teste.sql"
migrar "$B" "$D"
confere "saída diferente de 0" $([ "$RC" -ne 0 ]; echo $?)
confere "cita 'outro_nome'" "$(contem 'outro_nome')"
confere "cita 'teste'" "$(contem 'teste')"
confere "nada aplicado" $([ "$(sql "$B" "select to_regclass('public.est_f2e_e') is null")" = "t" ]; echo $?)
confere "nem as reais pendentes foram registradas" $([ "$(sql "$B" "select count(*) from supabase_migrations.schema_migrations where name not like 'antiga\_%' and name <> 'outro_nome'")" = "0" ]; echo $?)

echo "== (f) --dry-run não aplica nada"
B=$(banco_antigo f)
D=$(pasta f)
printf 'create table public.est_f2e_f (x int);\n' >"$D/${PROXIMA}_teste.sql"
migrar "$B" "$D" --dry-run
confere "saída 0" $([ "$RC" -eq 0 ]; echo $?)
confere "diz 'dry-run'" "$(contem 'dry-run')"
confere "lista ${PROXIMA}_teste" "$(contem "${PROXIMA}_teste")"
for n in "${REAIS[@]}"; do confere "lista $n" "$(contem "$n")"; done
confere "tabela não criada" $([ "$(sql "$B" "select to_regclass('public.est_f2e_f') is null")" = "t" ]; echo $?)
confere "nada além do registro antigo (nem ${PROXIMA} nem as reais)" $([ "$(sql "$B" "select count(*) from supabase_migrations.schema_migrations where name not like 'antiga\_%'")" = "0" ]; echo $?)
B=$(novo_banco f2)
migrar "$B" "$REPO/db/migrations" --dry-run
confere "banco vazio: saída 0" $([ "$RC" -eq 0 ]; echo $?)
confere "banco vazio: lista 0001_base" "$(contem '0001_base')"
confere "banco vazio: nem o shim foi aplicado" $([ "$(sql "$B" "select count(*) from pg_namespace where nspname in ('auth','supabase_migrations')")" = "0" ]; echo $?)

echo "== (f2) aviso ao serviço de dados: 'notify pgrst, reload schema' só quando aplicou migration"
ouvir() { # $1 = banco, $2 = segundos de escuta, $3 = arquivo de saída; escuta o canal pgrst numa 2ª conexão
  psql "$SERVIDOR/$1" -X -q -c "listen pgrst" -c "select pg_sleep($2)" -c "select 'fim_da_escuta'" >"$3" 2>&1 &
  OUVINTE=$!
}
B=$(banco_antigo f3)
ouvir "$B" 12 "$TMP/ouve_aplicou.txt"
sleep 1
migrar "$B" "$REPO/db/migrations"
wait "$OUVINTE"
confere "migrate aplicou (saída 0)" $([ "$RC" -eq 0 ]; echo $?)
confere "com migration aplicada: avisou 'reload schema'" $(grep -qF 'reload schema' "$TMP/ouve_aplicou.txt"; echo $?)
ouvir "$B" 4 "$TMP/ouve_nada.txt"
sleep 1
migrar "$B" "$REPO/db/migrations"
wait "$OUVINTE"
confere "segunda rodada (0 aplicadas): não avisou" $(! grep -qF 'reload schema' "$TMP/ouve_nada.txt"; echo $?)
B=$(banco_antigo f4)
ouvir "$B" 4 "$TMP/ouve_dry.txt"
sleep 1
migrar "$B" "$REPO/db/migrations" --dry-run
wait "$OUVINTE"
confere "--dry-run: não avisou" $(! grep -qF 'reload schema' "$TMP/ouve_dry.txt"; echo $?)
confere "escuta de controle terminou" $(grep -qF 'fim_da_escuta' "$TMP/ouve_dry.txt"; echo $?)

echo "== (g) 0001 com nome antigo mas registro incompleto: aborta"
B=$(banco_antigo g)
sql "$B" "delete from supabase_migrations.schema_migrations where version = '0175'" >/dev/null
migrar "$B" "$REPO/db/migrations"
confere "saída diferente de 0" $([ "$RC" -ne 0 ]; echo $?)
confere "cita os dois nomes" $([ "$(contem 'base')" -eq 0 ] && [ "$(contem 'antiga_0001')" -eq 0 ]; echo $?)

echo "== (h) lacuna e duplicata de versão na pasta: aborta"
B=$(novo_banco h)
D=$(pasta h1)
printf 'select 1;\n' >"$D/${PROXIMA}_a.sql"
printf 'select 1;\n' >"$D/${DEPOIS}_c.sql"
migrar "$B" "$D"
confere "lacuna: saída diferente de 0" $([ "$RC" -ne 0 ]; echo $?)
confere "lacuna: mensagem 'lacuna'" "$(contem 'lacuna')"
D=$(pasta h2)
printf 'select 1;\n' >"$D/${PROXIMA}_a.sql"
printf 'select 1;\n' >"$D/${PROXIMA}_b.sql"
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
