#!/usr/bin/env bash
# Prova da migration 0230 (NC, segunda entrega) em dois pontos que a suíte em transação única não alcança:
#   1. a migration passa sobre um banco que JÁ tem NC cancelada, aberta e ficha com marca antiga (nada muda de etapa; o prazo do cliente
#      nasce em 7; a marca antiga continua comparada com a fórmula antiga, então NC cancelada antiga não parece "mudada" por acidente);
#   2. as travas valem com sessões simultâneas: várias sessões decidem o mesmo pedido ao mesmo tempo (uma só decisão vale e a NC
#      fica coerente com ela) e várias sessões pedem o cancelamento da mesma NC (um só pedido em conferência).
# Cria e apaga um banco próprio (`nc_segunda_entrega_teste`) no servidor informado; não toca em outro banco. Dados fictícios.
#
# Uso: db/tests/nc_segunda_entrega_test.sh postgresql://postgres:senha@host:5432/postgres
# (de dentro da imagem postgis, como o nc_renascimento_test.sh, ou com psql local).
set -u
SERVIDOR="${1:?informe a URL do servidor (base postgres)}"
RAIZ="$(cd "$(dirname "$0")/../.." && pwd)"
BASE=nc_segunda_entrega_teste
URL="${SERVIDOR%/*}/$BASE"
ADMIN=(psql "$SERVIDOR" -X -q -v ON_ERROR_STOP=1 -At)
PSQL=(psql "$URL" -X -q -v ON_ERROR_STOP=1 -At)
TMP="$(mktemp -d)"
FALHAS=0

T=00000000-0000-0000-0000-0000000c2300
P=00000000-0000-0000-0000-0000000c2301
O=00000000-0000-0000-0000-0000000c2302
ADM=00000000-0000-0000-0000-0000000c2303
G1=00000000-0000-0000-0000-0000000c2304
G2=00000000-0000-0000-0000-0000000c2305
F=00000000-0000-0000-0000-0000000c2306

limpar() { rm -rf "$TMP"; "${ADMIN[@]}" -c "drop database if exists $BASE with (force)" >/dev/null 2>&1 || true; }
trap limpar EXIT
confere() { # $1 descrição, $2 esperado, $3 obtido
  if [ "$2" = "$3" ]; then echo "  ok   $1"; else echo "  ERRO $1: esperado '$2', obtido '$3'"; FALHAS=$((FALHAS + 1)); fi
}
claims() { # $1 usuário -> JSON da sessão
  printf '{"role":"authenticated","aud":"authenticated","sub":"%s","app_metadata":{"tenant_id":"%s"}}' "$1" "$T"
}

# Cópia da pasta de migrations sem a 0230 (o "antes"). Se faltar a 0228 (trabalho de outra frente), entra um arquivo vazio na numeração.
mkdir "$TMP/antes"
for f in "$RAIZ"/db/migrations/*.sql; do
  n="$(basename "$f")"
  case "$n" in 0230_*) ;; *) cp "$f" "$TMP/antes/$n" ;; esac
done
if ! ls "$TMP/antes"/0228_*.sql >/dev/null 2>&1; then echo "select 1;" > "$TMP/antes/0228_vazio.sql"; fi

"${ADMIN[@]}" -c "drop database if exists $BASE with (force)" >/dev/null
"${ADMIN[@]}" -c "create database $BASE" >/dev/null

echo "Migrations até a anterior à 0230"
MIGRACOES_DIR="$TMP/antes" "$RAIZ/db/tools/migrate.sh" "$URL" >/dev/null 2>&1 || { echo "  ERRO: migrations anteriores não aplicaram"; exit 1; }

echo "Dados que já existem antes da 0230: NC cancelada com marca antiga, NC aberta, ficha com cabeçalho"
"${PSQL[@]}" >/dev/null <<SQL
insert into public.tenant (id, nome, slug, status) values ('$T', 'Cliente NC 2a Entrega', 'cliente-nc-2a', 'ativo');
insert into public.projeto (id, tenant_id, nome, codigo) values ('$P', '$T', 'Projeto NC 2a', 'NC2');
insert into public.obra (id, tenant_id, projeto_id, nome, codigo, status) values ('$O', '$T', '$P', 'Obra NC 2a', 'NC2A', 'ativo');
insert into public.app_user (id, tenant_id, nome, email, is_tenant_admin, criado_em) values
  ('$ADM', '$T', 'Admin NC 2a', 'adm.nc2@exemplo.test', true, '2020-01-01'),
  ('$G1', '$T', 'Gestor 1 NC 2a', 'g1.nc2@exemplo.test', false, '2021-01-01'),
  ('$G2', '$T', 'Gestor 2 NC 2a', 'g2.nc2@exemplo.test', false, '2022-01-01');
insert into public.projeto_membership (user_id, projeto_id, role, criado_em) values
  ('$G1', '$P', 'gestor', '2021-01-01'), ('$G2', '$P', 'gestor', '2022-01-01');
insert into public.ficha_en_saio (id, tenant_id, obra_id, fe_code, familia, unidade, obra, estaca_km, contrato, data_coleta, data_ensaio, atributos, resultado_bruto)
values ('$F', '$T', '$O', 'FE17', 'ligantes', 'MPa', 'Obra NC 2a', '1+000', 'CTR-NC2', '2026-08-01', '2026-08-01',
        '{"fck": 30, "obs": "primeira"}'::jsonb, '{"teor": 5.1}'::jsonb);
insert into public.tarefa (id, tenant_id, obra_id, titulo, prioridade, origem_tipo, origem_id, criado_por) values
  ('00000000-0000-0000-0000-0000000c2311', '$T', '$O', 'NC cancelada antiga', 'alta', 'nc', '$F', '$G1'),
  ('00000000-0000-0000-0000-0000000c2312', '$T', '$O', 'NC aberta antiga', 'alta', 'nc', 'origem-aberta', '$G1');
update public.tarefa_nc set motivo_cancelamento = 'Duplicada.' where tarefa_id = '00000000-0000-0000-0000-0000000c2311';
update public.tarefa set etapa_nc = 'cancelada' where id = '00000000-0000-0000-0000-0000000c2311';
SQL
ESTADO_ANTES="$("${PSQL[@]}" -c "select string_agg(id || ':' || coalesce(etapa_nc, '-') || ':' || status, ',' order by id) from public.tarefa where tenant_id = '$T'")"
MARCA_ANTES="$("${PSQL[@]}" -c "select ficha_medidas_hash from public.tarefa_nc where tarefa_id = '00000000-0000-0000-0000-0000000c2311'")"
confere "a NC cancelada antiga guardou a marca antiga" "sim" "$([ -n "$MARCA_ANTES" ] && echo sim || echo nao)"

echo "Aplica a 0230 sobre esse banco"
"$RAIZ/db/tools/migrate.sh" "$URL" >/dev/null 2>&1 && ok=sim || ok=nao
confere "a 0230 aplicou sobre banco com NC cancelada" "sim" "$ok"
confere "nenhuma tarefa mudou de etapa nem de status" "$ESTADO_ANTES" "$("${PSQL[@]}" -c "select string_agg(id || ':' || coalesce(etapa_nc, '-') || ':' || status, ',' order by id) from public.tarefa where tenant_id = '$T'")"
confere "a marca antiga ficou como estava e a nova nasce nula" "$MARCA_ANTES|" "$("${PSQL[@]}" -c "select ficha_medidas_hash || '|' || coalesce(ficha_medidas_hash_v2, '') from public.tarefa_nc where tarefa_id = '00000000-0000-0000-0000-0000000c2311'")"
confere "o prazo do cliente existente nasce em 7 dias" "7" "$("${PSQL[@]}" -c "select prazo_nc_automatica_dias from public.tenant where id = '$T'")"
confere "não há pedido nem retorno gravado" "0 0" "$("${PSQL[@]}" -c "select (select count(*) from public.nc_cancelamento_pedido) || ' ' || (select count(*) from public.tarefa_nc_retorno)")"

mudou() { "${PSQL[@]}" -c "select public.nc_ficha_mudou_desde_cancelamento('00000000-0000-0000-0000-0000000c2311')"; }
confere "ficha igual: a NC cancelada antiga não parece mudada" "f" "$(mudou)"
"${PSQL[@]}" -c "update public.ficha_en_saio set atributos = '{\"fck\": 99, \"obs\": \"x\"}' where id = '$F'" >/dev/null
confere "só o cabeçalho mudou: a marca antiga não vê (segue como antes)" "f" "$(mudou)"
"${PSQL[@]}" -c "update public.ficha_en_saio set resultado_bruto = '{\"teor\": 5.9}' where id = '$F'" >/dev/null
confere "o valor medido mudou: a marca antiga vê" "t" "$(mudou)"

# Sessão que roda um comando como o usuário e segura a transação 2 s: devolve ok ou o SQLSTATE.
sessao() { # $1 usuário, $2 comando SQL (um select)
  "${PSQL[@]}" -c "do \$\$ begin perform set_config('request.jwt.claims', '$(claims "$1")', true); perform ($2); perform pg_sleep(2); raise notice 'ok'; exception when others then raise notice '%', sqlstate; end \$\$" 2>&1 | sed -n 's/.*NOTICE:  //p'
}

NC=00000000-0000-0000-0000-0000000c2321
"${PSQL[@]}" -c "insert into public.tarefa (id, tenant_id, obra_id, titulo, prioridade, origem_tipo, origem_id, criado_por) values ('$NC', '$T', '$O', 'NC corrida', 'alta', 'nc', 'origem-corrida', '$G1')" >/dev/null

echo "Sessões simultâneas: 4 pedidos de cancelamento da mesma NC"
for i in 1 2 3 4; do
  ( sessao "$G1" "select public.nc_cancelamento_pedir('$NC', 'erro_digitacao', 'Pedido $i.', 'Folha $i.')" > "$TMP/p$i" ) &
done
wait
confere "um pedido passou e três foram recusados (23505)" "1 3" "$(cat "$TMP"/p? | grep -c '^ok$') $(cat "$TMP"/p? | grep -c '^23505$')"
confere "um só pedido em conferência no banco" "1" "$("${PSQL[@]}" -c "select count(*) from public.nc_cancelamento_pedido where tarefa_id = '$NC' and decisao = 'pendente'")"

echo "Sessões simultâneas: 3 decisões do mesmo pedido (aceitar, aceitar, recusar)"
PED="$("${PSQL[@]}" -c "select id from public.nc_cancelamento_pedido where tarefa_id = '$NC' and decisao = 'pendente'")"
( sessao "$ADM" "select public.nc_cancelamento_decidir('$PED', true)" > "$TMP/d1" ) &
( sessao "$G2" "select public.nc_cancelamento_decidir('$PED', true)" > "$TMP/d2" ) &
( sessao "$ADM" "select public.nc_cancelamento_decidir('$PED', false, 'Não procede.')" > "$TMP/d3" ) &
wait
confere "uma decisão passou e duas foram recusadas (23514: já decidido)" "1 2" "$(cat "$TMP"/d? | grep -c '^ok$') $(cat "$TMP"/d? | grep -c '^23514$')"
DECISAO="$("${PSQL[@]}" -c "select decisao from public.nc_cancelamento_pedido where id = '$PED'")"
ETAPA="$("${PSQL[@]}" -c "select etapa_nc from public.tarefa where id = '$NC'")"
if [ "$DECISAO" = "aceito" ]; then ESPERADA=cancelada; else ESPERADA=aberta; fi
confere "a etapa da NC é coerente com a decisão que valeu ($DECISAO)" "$ESPERADA" "$ETAPA"
confere "o pedido foi decidido uma só vez por pessoa diferente de quem pediu" "1" "$("${PSQL[@]}" -c "select count(*) from public.nc_cancelamento_pedido where id = '$PED' and decidido_por is not null and decidido_por <> solicitado_por")"

echo "Sessões simultâneas: decidir aceitar e retirar o mesmo pedido"
NC2=00000000-0000-0000-0000-0000000c2322
"${PSQL[@]}" -c "insert into public.tarefa (id, tenant_id, obra_id, titulo, prioridade, origem_tipo, origem_id, criado_por) values ('$NC2', '$T', '$O', 'NC corrida 2', 'alta', 'nc', 'origem-corrida-2', '$G1')" >/dev/null
sessao "$G1" "select public.nc_cancelamento_pedir('$NC2', 'ensaio_invalido', 'Ensaio inválido.', 'Laudo 1.')" >/dev/null
PED2="$("${PSQL[@]}" -c "select id from public.nc_cancelamento_pedido where tarefa_id = '$NC2' and decisao = 'pendente'")"
( sessao "$ADM" "select public.nc_cancelamento_decidir('$PED2', true)" > "$TMP/r1" ) &
( sessao "$G1" "(select public.nc_cancelamento_retirar('$PED2') is null)" > "$TMP/r2" ) &
wait
confere "uma das duas passou e a outra foi recusada (23514)" "1 1" "$(cat "$TMP"/r1 "$TMP"/r2 | grep -c '^ok$') $(cat "$TMP"/r1 "$TMP"/r2 | grep -c '^23514$')"
DECISAO2="$("${PSQL[@]}" -c "select decisao from public.nc_cancelamento_pedido where id = '$PED2'")"
ETAPA2="$("${PSQL[@]}" -c "select etapa_nc from public.tarefa where id = '$NC2'")"
if [ "$DECISAO2" = "aceito" ]; then ESPERADA2=cancelada; else ESPERADA2=aberta; fi
confere "a etapa da NC é coerente com o que valeu ($DECISAO2)" "$ESPERADA2" "$ETAPA2"

echo "Sessões simultâneas: A duplica B e B duplica A, confirmados ao mesmo tempo por duas pessoas"
NA=00000000-0000-0000-0000-0000000c2331
NB=00000000-0000-0000-0000-0000000c2332
"${PSQL[@]}" -c "insert into public.tarefa (id, tenant_id, obra_id, titulo, prioridade, origem_tipo, origem_id, criado_por) values ('$NA', '$T', '$O', 'NC par A', 'alta', 'nc', 'origem-par-a', '$G1'), ('$NB', '$T', '$O', 'NC par B', 'alta', 'nc', 'origem-par-b', '$G1')" >/dev/null
sessao "$G1" "select public.nc_cancelamento_pedir('$NA', 'duplicada', 'Repete a B.', 'Mesma ficha.', '$NB')" >/dev/null
sessao "$G1" "select public.nc_cancelamento_pedir('$NB', 'duplicada', 'Repete a A.', 'Mesma ficha.', '$NA')" >/dev/null
PEDA="$("${PSQL[@]}" -c "select id from public.nc_cancelamento_pedido where tarefa_id = '$NA' and decisao = 'pendente'")"
PEDB="$("${PSQL[@]}" -c "select id from public.nc_cancelamento_pedido where tarefa_id = '$NB' and decisao = 'pendente'")"
( sessao "$ADM" "select public.nc_cancelamento_decidir('$PEDA', true)" > "$TMP/c1" ) &
( sessao "$G2" "select public.nc_cancelamento_decidir('$PEDB', true)" > "$TMP/c2" ) &
wait
confere "uma confirmação passou e a outra foi recusada (23514), sem impasse (40P01)" "1 1 0" "$(cat "$TMP"/c1 "$TMP"/c2 | grep -c '^ok$') $(cat "$TMP"/c1 "$TMP"/c2 | grep -c '^23514$') $(cat "$TMP"/c1 "$TMP"/c2 | grep -c '^40P01$')"
confere "só uma das duas NC terminou cancelada" "1" "$("${PSQL[@]}" -c "select count(*) from public.tarefa where id in ('$NA', '$NB') and etapa_nc = 'cancelada'")"
confere "o pedido da NC que ficou aberta segue em conferência" "1" "$("${PSQL[@]}" -c "select count(*) from public.nc_cancelamento_pedido p join public.tarefa t on t.id = p.tarefa_id where t.id in ('$NA', '$NB') and t.etapa_nc = 'aberta' and p.decisao = 'pendente'")"

echo
if [ "$FALHAS" -eq 0 ]; then echo "Todas as conferências passaram."; exit 0; else echo "$FALHAS conferência(s) falharam."; exit 1; fi
