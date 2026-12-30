#!/usr/bin/env bash
# db/tests/datum_0214_test.sh — testa o item 1 da migration 0214 (rótulo da altitude do terreno primitivo)
# em bancos descartáveis (prefixo est_0214_). Não toca em outro banco.
#
#   docker run --rm --network host -v "$PWD":/repo -w /repo postgis/postgis:17-3.5 \
#     bash db/tests/datum_0214_test.sh postgresql://postgres:testpw@127.0.0.1:5432
#
# O argumento é a URL do servidor SEM nome de banco. Precisa de `psql` no PATH.
# Código de saída 0 = todos os casos passaram.
#
# Por que fora da suíte de acesso: a suíte roda no banco já migrado (com a 0214), e este item só age sobre linhas
# que existiam ANTES dela. O teste migra um banco até a 0213 (pasta de migrations sem a 0214, via MIGRACOES_DIR),
# grava linhas com o rótulo antigo, aplica a 0214 pelo migrate.sh e confere.
set -uo pipefail

SERVIDOR="${1:-}"
if [ -z "$SERVIDOR" ]; then
  echo "uso: db/tests/datum_0214_test.sh <postgresql://usuario:senha@host:porta>" >&2
  exit 2
fi

cd "$(dirname "$0")/../.."
TMP=$(mktemp -d)
FALHAS=0
A="$SERVIDOR/est_0214_a"
B="$SERVIDOR/est_0214_b"

cleanup() {
  psql "$SERVIDOR/postgres" -X -q -c "drop database if exists est_0214_a" -c "drop database if exists est_0214_b" >/dev/null 2>&1
  rm -rf "$TMP"
}
trap cleanup EXIT

q() { psql "$1" -X -tA -v ON_ERROR_STOP=1 -c "$2"; }
ok() { # nome, esperado, obtido
  if [ "$2" = "$3" ]; then echo "PASS $1"; else echo "FAIL $1 (esperado '$2', obtido '$3')"; FALHAS=$((FALHAS + 1)); fi
}

# Pasta de migrations só até a 0213 (número abaixo de 0214): uma migration posterior (0215 em diante) abriria lacuna na numeração.
mkdir "$TMP/mig"
for f in db/migrations/*.sql; do
  n=$(basename "$f"); n=$((10#${n%%_*}))
  [ "$n" -lt 214 ] && cp "$f" "$TMP/mig/"
done

psql "$SERVIDOR/postgres" -X -q -v ON_ERROR_STOP=1 -c "drop database if exists est_0214_a" -c "drop database if exists est_0214_b" \
  -c "create database est_0214_a" -c "create database est_0214_b" || exit 1
MIGRACOES_DIR="$TMP/mig" bash db/tools/migrate.sh "$A" >/dev/null || { echo "FAIL migrar o banco A até a 0213"; exit 1; }

# Dados: 2 linhas da topografia com o rótulo antigo, 1 da topografia com outro datum, 1 da malha com o rótulo antigo.
psql "$A" -X -q -v ON_ERROR_STOP=1 -c "
insert into public.tenant (id, nome, slug) values ('00000000-0000-0000-0000-0000000000a1', 'Cliente teste', 'cliente-teste-0214');
insert into public.projeto (id, tenant_id, nome, codigo) values ('00000000-0000-0000-0000-00000000d001', '00000000-0000-0000-0000-0000000000a1', 'Concessão teste', 'DT14');
insert into public.eixo (id, tenant_id, projeto_id, codigo, rodovia, uf, tipo)
  values ('00000000-0000-0000-0000-00000000e001', '00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-00000000d001', 'RX001BA-PS', 'RX-001', 'BA', 'PS');
insert into public.eixo_perfil (tenant_id, projeto_id, eixo_id, trecho_snv, km, cota_m, fonte, fonte_ref, precisao_m, dt_levantamento, datum_vertical, ponto, limite_m)
select '00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-00000000d001', '00000000-0000-0000-0000-00000000e001', 'T1', v.km, v.cota, v.fonte, 'arquivo-teste.xml#x', 0.05,
       date '2026-01-15', v.datum, case when v.fonte = 'topografia' then ST_SetSRID(ST_MakePoint(-40.1, -13.1), 4326) end, case when v.fonte = 'topografia' then 30 end
  from (values (10.05, 100.5, 'topografia', 'ortométrica (Imbituba)'), (10.15, 101.0, 'topografia', 'ortométrica (Imbituba)'),
               (10.25, 102.0, 'topografia', 'EGM2008'), (10.35, 103.0, 'malha_cota', 'ortométrica (Imbituba)')) v(km, cota, fonte, datum);
" || { echo "FAIL gravar os dados de teste"; exit 1; }

# `atualizado_em` fica de fora: o gatilho `trg_eixo_perfil_touch` o carimba em todo update (a trava da 0213 permite essa coluna mudar).
SNAP="select md5(string_agg((to_jsonb(p) - 'datum_vertical' - 'atualizado_em')::text, ',' order by p.id)) from public.eixo_perfil p"
ANTES=$(q "$A" "$SNAP")
ok "antes: 3 linhas com o rótulo antigo (2 da topografia e 1 da malha)" "3" "$(q "$A" "select count(*) from public.eixo_perfil where datum_vertical = 'ortométrica (Imbituba)'")"

MIGRACOES_DIR=db/migrations bash db/tools/migrate.sh "$A" >/dev/null || { echo "FAIL aplicar a 0214 no banco A"; exit 1; }

ok "topografia com o rótulo antigo: nenhuma" "0" "$(q "$A" "select count(*) from public.eixo_perfil where fonte = 'topografia' and datum_vertical = 'ortométrica (Imbituba)'")"
ok "as 2 linhas da topografia viraram elipsoidal" "2" "$(q "$A" "select count(*) from public.eixo_perfil where fonte = 'topografia' and datum_vertical = 'elipsoidal'")"
ok "a topografia com outro datum não mudou" "1" "$(q "$A" "select count(*) from public.eixo_perfil where fonte = 'topografia' and datum_vertical = 'EGM2008'")"
ok "a linha da malha manteve o rótulo antigo" "1" "$(q "$A" "select count(*) from public.eixo_perfil where fonte = 'malha_cota' and datum_vertical = 'ortométrica (Imbituba)'")"
ok "nada além do datum (e do carimbo atualizado_em) mudou, em todas as linhas" "$ANTES" "$(q "$A" "$SNAP")"
ok "uma linha de auditoria com o resumo (2 linhas)" "1|2" "$(q "$A" "select count(*) || '|' || coalesce(max((depois ->> 'linhas')::int), 0) from public.auditoria where entidade_tipo = 'eixo_perfil' and depois ->> 'evento' = 'datum_topografia_elipsoidal'")"
ok "o gatilho da trava está ligado" "O" "$(q "$A" "select tgenabled from pg_trigger where tgname = 'trg_eixo_perfil_trava_topografia' and tgrelid = 'public.eixo_perfil'::regclass")"
ok "a trava segue recusando mudar o datum" "23514" "$(psql "$A" -X -tA -v VERBOSITY=verbose -c "update public.eixo_perfil set datum_vertical = 'x' where fonte = 'topografia'" 2>&1 | grep -o '^ERROR:  [0-9A-Z]*' | grep -o '[0-9A-Z]*$')"
ok "a trava segue recusando mudar a cota" "23514" "$(psql "$A" -X -tA -v VERBOSITY=verbose -c "update public.eixo_perfil set cota_m = cota_m + 1 where fonte = 'topografia'" 2>&1 | grep -o '^ERROR:  [0-9A-Z]*' | grep -o '[0-9A-Z]*$')"
ok "a trava segue recusando apagar a linha" "23514" "$(psql "$A" -X -tA -v VERBOSITY=verbose -c "delete from public.eixo_perfil where fonte = 'topografia'" 2>&1 | grep -o '^ERROR:  [0-9A-Z]*' | grep -o '[0-9A-Z]*$')"

# Repetir o arquivo da migration não muda nada nem grava outra auditoria (idempotente).
psql "$A" -X -q -1 -v ON_ERROR_STOP=1 -f db/migrations/0214_*.sql >/dev/null 2>&1 || { echo "FAIL repetir a 0214"; FALHAS=$((FALHAS + 1)); }
ok "repetir a 0214: continua 1 linha de auditoria e o snapshot igual" "1|$ANTES" "$(q "$A" "select count(*) from public.auditoria where depois ->> 'evento' = 'datum_topografia_elipsoidal'")|$(q "$A" "$SNAP")"

# Banco sem linha para mudar: a 0214 não grava auditoria e deixa a trava ligada.
MIGRACOES_DIR=db/migrations bash db/tools/migrate.sh "$B" >/dev/null || { echo "FAIL migrar o banco B"; exit 1; }
ok "banco sem linha: nenhuma auditoria do rótulo" "0" "$(q "$B" "select count(*) from public.auditoria where depois ->> 'evento' = 'datum_topografia_elipsoidal'")"
ok "banco sem linha: gatilho da trava ligado" "O" "$(q "$B" "select tgenabled from pg_trigger where tgname = 'trg_eixo_perfil_trava_topografia' and tgrelid = 'public.eixo_perfil'::regclass")"

if [ "$FALHAS" -gt 0 ]; then echo "datum_0214_test: $FALHAS falha(s)"; exit 1; fi
echo "datum_0214_test: todos os casos passaram"
