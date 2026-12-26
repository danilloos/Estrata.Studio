#!/usr/bin/env bash
# Prova com conexões reais ao mesmo tempo de que reabrir um testemunho (0232) e pôr uma peça dele numa remessa não passam juntos, nos dois
# sentidos, e de que duas reaberturas simultâneas deixam um histórico só:
#   1. a peça entra na remessa primeiro (a transação segura a linha de extração por alguns segundos): a reabertura espera e é recusada;
#   2. a reabertura vem primeiro (a transação a segura por alguns segundos): a inclusão da peça espera e é recusada, e nada fica na remessa;
#   3. duas reaberturas ao mesmo tempo: uma passa, a outra é recusada ("ainda não foi marcado como extraído"), e o histórico tem um registro.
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
FALHAS=0
DIR="$(mktemp -d)"

limpar() {
  # Cada comando na sua transação e a trilha por último: apagar sondagem e projeto grava linhas de auditoria do gatilho.
  # O histórico e a remessa saem em cascata junto com a sondagem e o projeto (único apagamento aceito).
  for sql in \
    "delete from public.sondagem where projeto_id = '$P'" \
    "delete from public.projeto where id = '$P'" \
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

if [ "$FALHAS" -eq 0 ]; then echo "Reabertura de testemunho em concorrência: tudo certo."; else echo "Reabertura de testemunho em concorrência: $FALHAS falha(s)."; exit 1; fi
