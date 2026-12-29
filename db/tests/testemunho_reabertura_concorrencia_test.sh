#!/usr/bin/env bash
# Prova com conexões reais ao mesmo tempo de que reabrir um testemunho (0232) e pôr uma peça dele numa remessa não passam juntos, nos dois
# sentidos, e de que duas reaberturas simultâneas deixam um histórico só:
#   1. a peça entra na remessa primeiro (a transação segura a linha de extração por alguns segundos): a reabertura espera e é recusada;
#   2. a reabertura vem primeiro (a transação a segura por alguns segundos): a inclusão da peça espera e é recusada, e nada fica na remessa;
#   3. duas reaberturas ao mesmo tempo: uma passa, a outra é recusada ("ainda não foi marcado como extraído"), e o histórico tem um registro;
#   4. dois despachos ao mesmo tempo (0244): o segundo espera e recebe o número seguinte da guia; o mesmo testemunho só entra em um;
#   5. despachar e excluir o mesmo testemunho ao mesmo tempo (0244): só o primeiro passa, nos dois sentidos;
#   6. retirar e cancelar ao mesmo tempo (0244): a retirada espera, é recusada, e cada testemunho tem um registro só no histórico;
#   7. receber e cancelar ao mesmo tempo (0245): só o primeiro passa, nos dois sentidos.
# A suíte em transação única (rls_isolation_test.sql) não consegue ter duas sessões; este script grava de verdade num banco DESCARTÁVEL,
# já migrado (db/tools/migrate.sh), como usuário comum (papel authenticated, gestor da concessão) e apaga o que criou ao fim, EXCETO a
# linha do cliente fictício (apagar um cliente falha: o gatilho de auditoria do próprio cliente aponta para ele). Fica um cliente vazio;
# use um banco descartável. Dados fictícios.
#
# Uso: db/tests/testemunho_reabertura_concorrencia_test.sh postgresql://postgres:senha@host:5432/base_migrada
# (de dentro da imagem postgis, como o migrate_registro_test.sh, ou com psql local).
set -u
URL="${1:?informe a URL do banco descartável (com o nome da base)}"
PSQL=(psql "$URL" -X -q -v ON_ERROR_STOP=1 -At)

T=00000000-0000-0000-0000-00000000c0f1
P=00000000-0000-0000-0000-00000000c0f2
U=00000000-0000-0000-0000-00000000c0f3
L=00000000-0000-0000-0000-00000000c0f4
FALHAS=0
DIR="$(mktemp -d)"

limpar() {
  # Cada comando na sua transação e a trilha por último: apagar sondagem e projeto grava linhas de auditoria do gatilho.
  # O histórico e a remessa saem em cascata junto com a sondagem e o projeto (único apagamento aceito).
  for sql in \
    "delete from public.sondagem where projeto_id = '$P'" \
    "delete from public.projeto where id = '$P'" \
    "delete from public.laboratorio where id = '$L'" \
    "delete from public.auditoria where tenant_id = '$T'" \
    "delete from public.app_user where id = '$U'" \
    "delete from public.tenant where id = '$T'"; do
    "${PSQL[@]}" -c "$sql" >/dev/null 2>&1 || true
  done
  rm -rf "$DIR"
}
trap limpar EXIT
limpar
DIR="$(mktemp -d)"

"${PSQL[@]}" >/dev/null <<SQL
insert into public.tenant (id, nome, slug, status) values ('$T', 'Cliente Reabertura', 'cliente-reabertura-teste', 'ativo') on conflict (id) do nothing;
insert into public.projeto (id, tenant_id, nome, codigo) values ('$P', '$T', 'Projeto Reabertura', 'REABERTURA');
insert into public.app_user (id, tenant_id, nome, email, is_tenant_admin) values ('$U', '$T', 'Gestor Reabertura', 'reabertura@exemplo.test', false);
insert into public.projeto_membership (user_id, projeto_id, role) values ('$U', '$P', 'gestor');
insert into public.testemunho_remessa (tenant_id, projeto_id, codigo, data_envio, transportado_por) values ('$T', '$P', 'REAB-1', current_date, 'Transportador Exemplo');
insert into public.laboratorio (id, tenant_id, nome) values ('$L', '$T', 'Laboratório Exemplo');
SQL

CLAIMS="{\"role\":\"authenticated\",\"aud\":\"authenticated\",\"sub\":\"$U\",\"app_metadata\":{\"tenant_id\":\"$T\"}}"

# Cria um testemunho extraído com a peça A e a foto da pista; devolve o id.
novo() {
  "${PSQL[@]}" <<SQL
with s as (
  insert into public.sondagem (tenant_id, projeto_id, codigo, tipo, prof_final_m, geom)
  values ('$T', '$P', 'ignorado', 'testemunho', 0.1, ST_SetSRID(ST_MakePoint(-39.0, -9.5), 4326)) returning id),
c as (
  insert into public.sondagem_camada (tenant_id, projeto_id, sondagem_id, prof_de_m, prof_ate_m, descricao)
  select '$T', '$P', id, 0, 0.1, 'x' from s),
d as (
  insert into public.testemunho_dado (tenant_id, projeto_id, sondagem_id) select '$T', '$P', id from s),
f as (
  insert into public.sondagem_anexo (tenant_id, projeto_id, sondagem_id, tipo, storage_key, nome_arquivo, mime, tamanho_bytes)
  select '$T', '$P', id, 'foto_pista_testemunho', 'tp/' || gen_random_uuid()::text, 'f.jpg', 'image/jpeg', 10 from s)
select id from s;
SQL
}
extrair() { "${PSQL[@]}" -c "update public.testemunho_dado set extraido_em = now() where sondagem_id = '$1'" >/dev/null; }

# Reabre como o gestor; $2 = segundos que a transação segura a linha depois de reabrir (0 = nenhum). Imprime "ok" ou a frase do erro.
reabrir() {
  local r
  if r="$("${PSQL[@]}" -c "begin; set local role authenticated; select set_config('request.jwt.claims', '$CLAIMS', true);
                           select public.testemunho_reabrir('$1', 'engano de marcação'); select pg_sleep(${2:-0}); commit;" 2>&1 >/dev/null)"; then
    echo ok
  else
    echo "$r" | grep -m1 -o 'ERROR:.*' | sed 's/^ERROR: *//'
  fi
}
# Põe a peça A na remessa; $2 = segundos que a transação segura a linha depois de inserir. Imprime "ok" ou a frase do erro.
incluir() {
  local r
  if r="$("${PSQL[@]}" -c "begin;
                           insert into public.testemunho_remessa_item (tenant_id, projeto_id, remessa_id, sondagem_id, sufixo, caixa)
                           select '$T', '$P', id, '$1', 'A', 'Caixa 1' from public.testemunho_remessa where projeto_id = '$P';
                           select pg_sleep(${2:-0}); commit;" 2>&1 >/dev/null)"; then
    echo ok
  else
    echo "$r" | grep -m1 -o 'ERROR:.*' | sed 's/^ERROR: *//'
  fi
}
# Despacha o testemunho como o gestor; $2 = segundos que a transação segura as linhas. Imprime "ok" ou a frase do erro.
despachar() {
  local r
  if r="$("${PSQL[@]}" -c "begin; set local role authenticated; select set_config('request.jwt.claims', '$CLAIMS', true);
                           select public.testemunho_remessa_despachar('$P', '$L', current_date - 1, 'Transportador Exemplo', null, '[{\"sondagem_id\": \"$1\", \"caixa\": 1}]');
                           select pg_sleep(${2:-0}); commit;" 2>&1 >/dev/null)"; then
    echo ok
  else
    echo "$r" | grep -m1 -o 'ERROR:.*' | sed 's/^ERROR: *//'
  fi
}
# Roda um comando como o gestor ($3 = gestor) ou como o dono do banco; $2 = segundos que a transação segura as linhas. Imprime "ok" ou a frase do erro.
rodar() {
  local r papel=""
  [ "${3:-}" = gestor ] && papel="set local role authenticated; select set_config('request.jwt.claims', '$CLAIMS', true);"
  if r="$("${PSQL[@]}" -c "begin; $papel $1; select pg_sleep(${2:-0}); commit;" 2>&1 >/dev/null)"; then
    echo ok
  else
    echo "$r" | grep -m1 -o 'ERROR:.*' | sed 's/^ERROR: *//'
  fi
}
confere() { # $1 descrição, $2 esperado (trecho), $3 obtido
  if [[ "$3" == *"$2"* ]]; then echo "  ok   $1"; else echo "  ERRO $1: esperado '$2', obtido '$3'"; FALHAS=$((FALHAS + 1)); fi
}
sql1() { "${PSQL[@]}" -c "$1"; }

# 1. A peça entra primeiro (segura a linha 4 s); a reabertura chega 1 s depois e espera.
S1="$(novo)"; extrair "$S1"
incluir "$S1" 4 >"$DIR/inclui1" &
sleep 1
INI=$(date +%s)
R1="$(reabrir "$S1" 0)"
FIM=$(date +%s)
wait
confere "peça na remessa primeiro: a reabertura é recusada" "tem peça em remessa" "$R1"
confere "peça na remessa primeiro: a inclusão passou" "ok" "$(cat "$DIR/inclui1")"
confere "peça na remessa primeiro: a reabertura esperou a outra transação (levou $((FIM - INI)) s)" "esperou" "$([ $((FIM - INI)) -ge 2 ] && echo esperou || echo "não esperou")"
confere "peça na remessa primeiro: o testemunho segue extraído e sem histórico" "true|0" "$(sql1 "select (extraido_em is not null)::text || '|' || (select count(*) from public.testemunho_reabertura where sondagem_id = '$S1') from public.testemunho_dado where sondagem_id = '$S1'")"

# 2. A reabertura vem primeiro (segura a linha 4 s); a inclusão chega 1 s depois e espera.
S2="$(novo)"; extrair "$S2"
reabrir "$S2" 4 >"$DIR/reabre2" &
sleep 1
INI=$(date +%s)
I2="$(incluir "$S2" 0)"
FIM=$(date +%s)
wait
confere "reabertura primeiro: a inclusão da peça é recusada" "Só entra na remessa a peça de um testemunho já extraído" "$I2"
confere "reabertura primeiro: a reabertura passou" "ok" "$(cat "$DIR/reabre2")"
confere "reabertura primeiro: a inclusão esperou a outra transação (levou $((FIM - INI)) s)" "esperou" "$([ $((FIM - INI)) -ge 2 ] && echo esperou || echo "não esperou")"
confere "reabertura primeiro: testemunho reaberto, histórico de 1 e nenhuma peça na remessa" "true|1|0" "$(sql1 "select (extraido_em is null)::text || '|' || (select count(*) from public.testemunho_reabertura where sondagem_id = '$S2') || '|' || (select count(*) from public.testemunho_remessa_item where sondagem_id = '$S2') from public.testemunho_dado where sondagem_id = '$S2'")"

# 3. Duas reaberturas ao mesmo tempo: uma passa, a outra é recusada.
S3="$(novo)"; extrair "$S3"
reabrir "$S3" 3 >"$DIR/reabre3a" &
sleep 1
R3B="$(reabrir "$S3" 0)"
wait
confere "duas reaberturas: a segunda é recusada" "ainda não foi marcado como extraído" "$R3B"
confere "duas reaberturas: a primeira passou" "ok" "$(cat "$DIR/reabre3a")"
confere "duas reaberturas: um registro só no histórico" "1" "$(sql1 "select count(*) from public.testemunho_reabertura where sondagem_id = '$S3'")"

# 4. Dois despachos ao mesmo tempo: números seguidos; o mesmo testemunho só entra em um.
S4="$(novo)"; extrair "$S4"
S5="$(novo)"; extrair "$S5"
despachar "$S4" 3 >"$DIR/despacho4" &
sleep 1
D5="$(despachar "$S5" 0)"
wait
confere "dois despachos: o primeiro passou" "ok" "$(cat "$DIR/despacho4")"
confere "dois despachos: o segundo passou" "ok" "$D5"
confere "dois despachos: números seguidos, sem repetir" "G-0001 G-0002" "$(sql1 "select string_agg(codigo, ' ' order by codigo) from public.testemunho_remessa where projeto_id = '$P' and codigo like 'G-%'")"
S6="$(novo)"; extrair "$S6"
despachar "$S6" 3 >"$DIR/despacho6" &
sleep 1
D6="$(despachar "$S6" 0)"
wait
confere "mesmo testemunho em dois despachos: o primeiro passou" "ok" "$(cat "$DIR/despacho6")"
confere "mesmo testemunho em dois despachos: o segundo é recusado" "já está em outro envio" "$D6"

# 5. Despachar e excluir o mesmo testemunho: quem chega depois espera e é recusado.
excluir() { rodar "update public.sondagem set excluido_em = now() where id = '$1'" "${2:-0}"; }
S7="$(novo)"; extrair "$S7"
despachar "$S7" 3 >"$DIR/despacho7" &
sleep 1
X7="$(excluir "$S7")"
wait
confere "despacho primeiro: o despacho passou" "ok" "$(cat "$DIR/despacho7")"
confere "despacho primeiro: a exclusão é recusada" "está em um envio ao laboratório" "$X7"
S8="$(novo)"; extrair "$S8"
excluir "$S8" 3 >"$DIR/exclui8" &
sleep 1
D8="$(despachar "$S8" 0)"
wait
confere "exclusão primeiro: a exclusão passou" "ok" "$(cat "$DIR/exclui8")"
confere "exclusão primeiro: o despacho é recusado" "Só vai ao laboratório o testemunho desta concessão" "$D8"

# 6. Cancelar (segura o envio 3 s) e retirar ao mesmo tempo.
S9="$(novo)"; extrair "$S9"
S10="$(novo)"; extrair "$S10"
E9="$(rodar "select public.testemunho_remessa_despachar('$P', '$L', current_date - 1, 'Transportador Exemplo', null, '[{\"sondagem_id\": \"$S9\", \"caixa\": 1}, {\"sondagem_id\": \"$S10\", \"caixa\": 1}]')" 0 gestor)"
confere "cancelar e retirar: o envio com dois testemunhos saiu" "ok" "$E9"
R9="$(sql1 "select remessa_id from public.testemunho_remessa_item where sondagem_id = '$S9' limit 1")"
rodar "select public.testemunho_remessa_cancelar('$R9', 'engano')" 3 gestor >"$DIR/cancela9" &
sleep 1
T9="$(rodar "select public.testemunho_remessa_retirar('$R9', '$S9', 'quebrou')" 0 gestor)"
wait
confere "cancelar e retirar: o cancelamento passou" "ok" "$(cat "$DIR/cancela9")"
confere "cancelar e retirar: a retirada é recusada" "já foi cancelado" "$T9"
confere "cancelar e retirar: um registro por testemunho e nenhuma peça no envio" "2|0" "$(sql1 "select (select count(*) from public.testemunho_remessa_retirada where remessa_id = '$R9') || '|' || (select count(*) from public.testemunho_remessa_item where remessa_id = '$R9')")"

# 7. Receber e cancelar ao mesmo tempo: quem chega depois espera e é recusado.
um_envio() { # $1 = testemunho; devolve o id do envio só com ele
  despachar "$1" 0 >/dev/null
  sql1 "select remessa_id from public.testemunho_remessa_item where sondagem_id = '$1' limit 1"
}
receber() { rodar "select public.testemunho_receber('$1', '$2', 'integra', true, null, null, null)" "${3:-0}" gestor; }
S11="$(novo)"; extrair "$S11"; R11="$(um_envio "$S11")"
receber "$R11" "$S11" 3 >"$DIR/recebe11" &
sleep 1
C11="$(rodar "select public.testemunho_remessa_cancelar('$R11', 'engano')" 0 gestor)"
wait
confere "recebimento primeiro: o recebimento passou" "ok" "$(cat "$DIR/recebe11")"
confere "recebimento primeiro: o cancelamento é recusado" "já começou a receber" "$C11"
S12="$(novo)"; extrair "$S12"; R12="$(um_envio "$S12")"
rodar "select public.testemunho_remessa_cancelar('$R12', 'engano')" 3 gestor >"$DIR/cancela12" &
sleep 1
C12="$(receber "$R12" "$S12")"
wait
confere "cancelamento primeiro: o cancelamento passou" "ok" "$(cat "$DIR/cancela12")"
confere "cancelamento primeiro: o recebimento é recusado" "foi cancelado" "$C12"

if [ "$FALHAS" -eq 0 ]; then echo "Reabertura de testemunho em concorrência: tudo certo."; else echo "Reabertura de testemunho em concorrência: $FALHAS falha(s)."; exit 1; fi
