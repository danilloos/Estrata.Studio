#!/usr/bin/env bash
# Prova da migration 0229 (NC que renasce) em dois pontos que a suíte em transação única não alcança:
#   1. a migration passa sobre um banco que JÁ tem NC encerrada, cancelada e aberta (nada muda de etapa, as colunas novas nascem nulas);
#   2. a trava única por origem vale com sessões simultâneas: várias sessões abrem NC da mesma origem ao mesmo tempo e só uma fica.
# Cria e apaga um banco próprio (`nc_renascimento_teste`) no servidor informado; não toca em outro banco. Dados fictícios.
#
# Uso: db/tests/nc_renascimento_test.sh postgresql://postgres:senha@host:5432/postgres
# (de dentro da imagem postgis, como o migrate_registro_test.sh, ou com psql local). Se não houver a migration 0228 na pasta
# (trabalho de outra frente em andamento), entra um arquivo vazio no lugar só para a numeração sem lacuna (só na cópia temporária).
set -u
SERVIDOR="${1:?informe a URL do servidor (base postgres)}"
RAIZ="$(cd "$(dirname "$0")/../.." && pwd)"
BASE=nc_renascimento_teste
URL="${SERVIDOR%/*}/$BASE"
ADMIN=(psql "$SERVIDOR" -X -q -v ON_ERROR_STOP=1 -At)
PSQL=(psql "$URL" -X -q -v ON_ERROR_STOP=1 -At)
TMP="$(mktemp -d)"
FALHAS=0

T=00000000-0000-0000-0000-0000000c2290
P=00000000-0000-0000-0000-0000000c2291
O=00000000-0000-0000-0000-0000000c2292
U=00000000-0000-0000-0000-0000000c2293

limpar() { rm -rf "$TMP"; "${ADMIN[@]}" -c "drop database if exists $BASE with (force)" >/dev/null 2>&1 || true; }
trap limpar EXIT
confere() { # $1 descrição, $2 esperado, $3 obtido
  if [ "$2" = "$3" ]; then echo "  ok   $1"; else echo "  ERRO $1: esperado '$2', obtido '$3'"; FALHAS=$((FALHAS + 1)); fi
}

mkdir "$TMP/antes" "$TMP/depois"
for f in "$RAIZ"/db/migrations/*.sql; do
  n="$(basename "$f")"
  # A 0230 (cancelar por pedido) fica de fora: este teste prova a 0229 sozinha, que ainda cancela direto.
  case "$n" in 0230_*) continue ;; esac
  cp "$f" "$TMP/depois/$n"
  case "$n" in 0229_*) ;; *) cp "$f" "$TMP/antes/$n" ;; esac
done
if ! ls "$TMP/antes"/0228_*.sql >/dev/null 2>&1; then
  echo "select 1;" > "$TMP/antes/0228_vazio.sql"
  echo "select 1;" > "$TMP/depois/0228_vazio.sql"
fi

"${ADMIN[@]}" -c "drop database if exists $BASE with (force)" >/dev/null
"${ADMIN[@]}" -c "create database $BASE" >/dev/null

echo "Migrations até a anterior à 0229"
MIGRACOES_DIR="$TMP/antes" "$RAIZ/db/tools/migrate.sh" "$URL" >/dev/null 2>&1 || { echo "  ERRO: migrations anteriores não aplicaram"; exit 1; }

echo "Dados que já existem antes da 0229: NC encerrada, cancelada, aberta, NC manual e card de lote concluído"
"${PSQL[@]}" >/dev/null <<SQL
insert into public.tenant (id, nome, slug, status) values ('$T', 'Cliente NC Renasce', 'cliente-nc-renasce', 'ativo');
insert into public.projeto (id, tenant_id, nome, codigo) values ('$P', '$T', 'Projeto NC Renasce', 'NCR');
insert into public.obra (id, tenant_id, projeto_id, nome, codigo, status) values ('$O', '$T', '$P', 'Obra NC Renasce', 'NCR1', 'ativo');
insert into public.app_user (id, tenant_id, nome, email, is_tenant_admin) values ('$U', '$T', 'Admin NC Renasce', 'adm.ncr@exemplo.test', true);
insert into public.tarefa (id, tenant_id, obra_id, titulo, prioridade, origem_tipo, origem_id, criado_por) values
  ('00000000-0000-0000-0000-0000000c2201', '$T', '$O', 'NC encerrada antiga', 'alta', 'nc', 'ficha-e', '$U'),
  ('00000000-0000-0000-0000-0000000c2202', '$T', '$O', 'NC cancelada antiga', 'alta', 'nc', 'ficha-c', '$U'),
  ('00000000-0000-0000-0000-0000000c2203', '$T', '$O', 'NC aberta antiga', 'alta', 'nc', 'ficha-a', '$U'),
  ('00000000-0000-0000-0000-0000000c2204', '$T', '$O', 'NC manual antiga', 'alta', 'nc', null, '$U');
insert into public.tarefa (id, tenant_id, obra_id, titulo, prioridade, origem_tipo, origem_id, criado_por) values
  ('00000000-0000-0000-0000-0000000c2205', '$T', '$O', 'Card de lote antigo', 'media', 'lote', 'lote-x', '$U');
update public.tarefa set status = 'concluida' where id = '00000000-0000-0000-0000-0000000c2205';
update public.tarefa_nc set motivo_cancelamento = 'Duplicada.' where tarefa_id = '00000000-0000-0000-0000-0000000c2202';
update public.tarefa set etapa_nc = 'cancelada' where id = '00000000-0000-0000-0000-0000000c2202';
update public.tarefa set etapa_nc = 'disposicao' where id = '00000000-0000-0000-0000-0000000c2201';
update public.tarefa_nc set disposicao = 'retrabalhar' where tarefa_id = '00000000-0000-0000-0000-0000000c2201';
update public.tarefa set etapa_nc = 'analise_causa' where id = '00000000-0000-0000-0000-0000000c2201';
update public.tarefa_nc set causa_raiz = 'causa' where tarefa_id = '00000000-0000-0000-0000-0000000c2201';
update public.tarefa set etapa_nc = 'acao_corretiva' where id = '00000000-0000-0000-0000-0000000c2201';
update public.tarefa_nc set acao_corretiva = 'acao' where tarefa_id = '00000000-0000-0000-0000-0000000c2201';
update public.tarefa set etapa_nc = 'verificacao_eficacia' where id = '00000000-0000-0000-0000-0000000c2201';
update public.tarefa_nc set evidencia_eficacia = 'prova' where tarefa_id = '00000000-0000-0000-0000-0000000c2201';
update public.tarefa set etapa_nc = 'encerrada' where id = '00000000-0000-0000-0000-0000000c2201';
SQL
ESTADO_ANTES="$("${PSQL[@]}" -c "select string_agg(id || ':' || coalesce(etapa_nc, '-') || ':' || status, ',' order by id) from public.tarefa where tenant_id = '$T'")"
tenta() { # $1 origem, $2 tipo, $3 id da nova -> imprime o SQLSTATE ou ok
  "${PSQL[@]}" -c "do \$\$ begin insert into public.tarefa (id, tenant_id, obra_id, titulo, prioridade, origem_tipo, origem_id, criado_por) values ('$3', '$T', '$O', 'Tarefa nova $1', 'alta', '$2', '$1', '$U'); raise notice 'ok'; exception when others then raise notice '%', sqlstate; end \$\$" 2>&1 | sed -n 's/.*NOTICE:  //p'
}
confere "antes da 0229 a ficha da NC encerrada é recusada (o defeito)" "23505" "$(tenta ficha-e nc 00000000-0000-0000-0000-0000000c2210)"

echo "Aplica a 0229 sobre esse banco"
MIGRACOES_DIR="$TMP/depois" "$RAIZ/db/tools/migrate.sh" "$URL" >/dev/null 2>&1 && ok=sim || ok=nao
confere "a 0229 aplicou sobre banco com NC terminadas" "sim" "$ok"
confere "nenhuma tarefa mudou de etapa nem de status" "$ESTADO_ANTES" "$("${PSQL[@]}" -c "select string_agg(id || ':' || coalesce(etapa_nc, '-') || ':' || status, ',' order by id) from public.tarefa where tenant_id = '$T'")"
confere "as colunas novas nascem nulas nas NC antigas" "0" "$("${PSQL[@]}" -c "select count(*) from public.tarefa_nc where tenant_id = '$T' and (nc_anterior_id is not null or cancelado_por is not null or cancelado_em is not null or ficha_medidas_hash is not null)")"

echo "Depois da 0229"
confere "a ficha da NC encerrada abre outra NC" "ok" "$(tenta ficha-e nc 00000000-0000-0000-0000-0000000c2211)"
confere "a nova NC aponta a encerrada" "00000000-0000-0000-0000-0000000c2201" "$("${PSQL[@]}" -c "select nc_anterior_id from public.tarefa_nc where tarefa_id = '00000000-0000-0000-0000-0000000c2211'")"
confere "a ficha da NC cancelada (sem marca guardada) abre outra NC" "ok" "$(tenta ficha-c nc 00000000-0000-0000-0000-0000000c2212)"
confere "a nova NC aponta a cancelada" "00000000-0000-0000-0000-0000000c2202" "$("${PSQL[@]}" -c "select nc_anterior_id from public.tarefa_nc where tarefa_id = '00000000-0000-0000-0000-0000000c2212'")"
confere "a ficha com NC ainda aberta não abre outra (23505)" "23505" "$(tenta ficha-a nc 00000000-0000-0000-0000-0000000c2213)"
confere "o card de lote concluído continua bloqueando a mesma origem (23505)" "23505" "$(tenta lote-x lote 00000000-0000-0000-0000-0000000c2214)"

echo "Sessões simultâneas: 6 reprovações da mesma ficha (origem nova) ao mesmo tempo"
sessao() { # $1 id; segura a transação por 2 s depois de inserir
  "${PSQL[@]}" -c "begin; insert into public.tarefa (id, tenant_id, obra_id, titulo, prioridade, origem_tipo, origem_id, criado_por) values ('$1', '$T', '$O', 'NC corrida', 'alta', 'nc', '$2', '$U'); select pg_sleep(2); commit;" >/dev/null 2>&1 && echo ok || echo erro
}
for i in 1 2 3 4 5 6; do
  ( sessao "00000000-0000-0000-0000-0000000c23$i$i" "ficha-corrida" > "$TMP/r$i" ) &
done
wait
confere "uma sessão passou e cinco foram recusadas" "1 5" "$(cat "$TMP"/r? | grep -c '^ok$') $(cat "$TMP"/r? | grep -c '^erro$')"
confere "só uma NC não terminada da ficha no banco" "1" "$("${PSQL[@]}" -c "select count(*) from public.tarefa where tenant_id = '$T' and origem_tipo = 'nc' and origem_id = 'ficha-corrida'")"

echo "Sessões simultâneas: 4 reprovações da ficha cuja NC já terminou"
"${PSQL[@]}" >/dev/null <<SQL
update public.tarefa_nc set motivo_cancelamento = 'Duplicada.' where tarefa_id = '00000000-0000-0000-0000-0000000c2211';
update public.tarefa set etapa_nc = 'cancelada' where id = '00000000-0000-0000-0000-0000000c2211';
SQL
for i in 1 2 3 4; do
  ( sessao "00000000-0000-0000-0000-0000000c24$i$i" "ficha-e" > "$TMP/s$i" ) &
done
wait
confere "uma sessão passou e três foram recusadas" "1 3" "$(cat "$TMP"/s? | grep -c '^ok$') $(cat "$TMP"/s? | grep -c '^erro$')"
confere "a ficha tem uma só NC não terminada" "1" "$("${PSQL[@]}" -c "select count(*) from public.tarefa where tenant_id = '$T' and origem_tipo = 'nc' and origem_id = 'ficha-e' and etapa_nc not in ('encerrada', 'cancelada')")"
confere "a que ficou aponta a última terminada (a cancelada agora)" "00000000-0000-0000-0000-0000000c2211" "$("${PSQL[@]}" -c "select n.nc_anterior_id from public.tarefa_nc n join public.tarefa t on t.id = n.tarefa_id where t.tenant_id = '$T' and t.origem_id = 'ficha-e' and t.etapa_nc = 'aberta'")"

echo
if [ "$FALHAS" -eq 0 ]; then echo "Todas as conferências passaram."; exit 0; else echo "$FALHAS conferência(s) falharam."; exit 1; fi
