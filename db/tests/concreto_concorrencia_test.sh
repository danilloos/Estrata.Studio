#!/usr/bin/env bash
# Prova com várias conexões reais ao mesmo tempo de que o código da moldagem de concreto (CPC-0001...) e o número do cilindro
# (1, 2, 3...) não repetem nem pulam: N moldagens simultâneas na mesma concessão recebem exatamente CPC-0001 a CPC-000N, uma cada;
# N cilindros simultâneos na mesma moldagem recebem os números 1 a N. A suíte em transação única (rls_isolation_test.sql) não
# consegue ter duas sessões; este script grava de verdade num banco DESCARTÁVEL, já migrado (até a 0234), e apaga o que criou ao
# fim, EXCETO a linha do cliente fictício (apagar um cliente falha no banco: o gatilho de auditoria do próprio cliente aponta para
# ele). Fica um cliente vazio; use um banco descartável. Dados fictícios. N no máximo 50 (teto de cilindros por moldagem).
# Desde a 0235 também prova, como usuário comum (gestor da concessão), que corrigir ou cancelar a moldagem e ligar um cilindro à ficha ao
# mesmo tempo esperam uma pela outra, nos dois sentidos, e que duas correções simultâneas deixam duas linhas de histórico encadeadas.
# O banco precisa estar migrado até a 0235. Use uma base NOVA a cada rodada: a moldagem cancelada não se apaga, então a obra e a
# concessão fictícias ficam no banco (a trilha de auditoria também impede apagar a obra) e uma segunda rodada na mesma base falha.
#
# Uso: db/tests/concreto_concorrencia_test.sh postgresql://postgres:senha@host:5432/base_migrada [N]
# (de dentro da imagem postgis, como o migrate_registro_test.sh, ou com psql local).
set -u
URL="${1:?informe a URL do banco descartável (com o nome da base)}"
N="${2:-20}"
PSQL=(psql "$URL" -X -q -v ON_ERROR_STOP=1 -At)

T=00000000-0000-0000-0000-00000000c0e1
P=00000000-0000-0000-0000-00000000c0e2
O=00000000-0000-0000-0000-00000000c0e3
U=00000000-0000-0000-0000-00000000c0e4
FALHAS=0
DIR="$(mktemp -d)"

limpar() {
  # Cada comando na sua transação e a trilha por último: apagar moldagem, obra e projeto grava linhas de auditoria do gatilho.
  # Cilindro ligado e moldagem cancelada não se apagam direto: saem em cascata com a obra e a concessão (único apagamento aceito).
  for sql in \
    "update public.concreto_cilindro set ficha_id = null, ficha_posicao = null where projeto_id = '$P'" \
    "delete from public.concreto_cilindro where projeto_id = '$P'" \
    "delete from public.concreto_moldagem where projeto_id = '$P'" \
    "delete from public.ficha_en_saio where obra_id = '$O'" \
    "delete from public.obra where id = '$O'" \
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
insert into public.tenant (id, nome, slug, status) values ('$T', 'Cliente Concreto', 'cliente-concreto-teste', 'ativo') on conflict (id) do nothing;
insert into public.projeto (id, tenant_id, nome, codigo) values ('$P', '$T', 'Projeto Concreto', 'CONCRETO');
insert into public.obra (id, tenant_id, projeto_id, nome, codigo, status) values ('$O', '$T', '$P', 'Obra Concreto', 'CONCRETO', 'ativo');
insert into public.app_user (id, tenant_id, nome, email, is_tenant_admin) values ('$U', '$T', 'Gestor Concreto', 'concreto@exemplo.test', false);
insert into public.projeto_membership (user_id, projeto_id, role) values ('$U', '$P', 'gestor');
SQL
CLAIMS="{\"role\":\"authenticated\",\"aud\":\"authenticated\",\"sub\":\"$U\",\"app_metadata\":{\"tenant_id\":\"$T\"}}"

confere() { # $1 descrição, $2 esperado, $3 obtido
  if [ "$2" = "$3" ]; then echo "  ok   $1"; else echo "  ERRO $1: esperado '$2', obtido '$3'"; FALHAS=$((FALHAS + 1)); fi
}

# 1. N sessões ao mesmo tempo, cada uma com a sua transação, criando uma moldagem com 1 cilindro na mesma concessão.
for _ in $(seq 1 "$N"); do
  "${PSQL[@]}" -c "select public.concreto_criar_moldagem('$P', '$O', 'Peça', '2026-12-01', null, 30, null, null, array[7])" >/dev/null &
done
wait

ESPERADO="$(for i in $(seq 1 "$N"); do printf 'CPC-%04d\n' "$i"; done | paste -sd, -)"
OBTIDO="$("${PSQL[@]}" -c "select string_agg(codigo, ',' order by codigo) from public.concreto_moldagem where projeto_id = '$P'")"
confere "$N moldagens simultâneas recebem CPC-0001 a CPC-$(printf '%04d' "$N"), sem repetir e sem pular" "$ESPERADO" "$OBTIDO"
confere "o contador da concessão parou em $N" "$N" "$("${PSQL[@]}" -c "select ultimo from public.concreto_contador where projeto_id = '$P'")"

# 2. N sessões ao mesmo tempo, cada uma incluindo um cilindro na MESMA moldagem (a primeira, CPC-0001, que já tem o cilindro 1).
M="$("${PSQL[@]}" -c "select id from public.concreto_moldagem where projeto_id = '$P' and codigo = 'CPC-0001'")"
for _ in $(seq 1 $((N - 1))); do
  "${PSQL[@]}" -c "insert into public.concreto_cilindro (tenant_id, projeto_id, moldagem_id, idade_prevista_dias) values ('$T', '$P', '$M', 28)" >/dev/null &
done
wait

ESPERADO="$(seq 1 "$N" | paste -sd, -)"
OBTIDO="$("${PSQL[@]}" -c "select string_agg(numero::text, ',' order by numero) from public.concreto_cilindro where moldagem_id = '$M'")"
confere "$N cilindros na mesma moldagem recebem os números 1 a $N, sem repetir e sem pular" "$ESPERADO" "$OBTIDO"
confere "o último número da moldagem parou em $N" "$N" "$("${PSQL[@]}" -c "select ultimo_cilindro from public.concreto_moldagem where id = '$M'")"
confere "a data prevista de todo cilindro é data da moldagem + idade" "0" \
  "$("${PSQL[@]}" -c "select count(*) from public.concreto_cilindro c join public.concreto_moldagem m on m.id = c.moldagem_id where c.projeto_id = '$P' and c.data_prevista_rompimento is distinct from m.data_moldagem + c.idade_prevista_dias")"

# 3. Corrigir, cancelar e ligar ao mesmo tempo (0235), como o gestor da concessão. A primeira transação segura as linhas por alguns segundos;
# a segunda chega 1 s depois e espera. Imprime "ok" ou a frase do erro.
como_gestor() { # $1 = comando SQL, $2 = segundos que a transação segura as linhas depois do comando
  local r
  if r="$("${PSQL[@]}" -c "begin; set local role authenticated; select set_config('request.jwt.claims', '$CLAIMS', true);
                           $1; select pg_sleep(${2:-0}); commit;" 2>&1 >/dev/null)"; then
    echo ok
  else
    echo "$r" | grep -m1 -o 'ERROR:.*' | sed 's/^ERROR: *//'
  fi
}
nova_moldagem() { "${PSQL[@]}" -c "select (public.concreto_criar_moldagem('$P', '$O', 'Peça', '2026-12-01', null, 30, null, null, array[7,7])).id"; }
nova_ficha() {
  "${PSQL[@]}" -c "insert into public.ficha_en_saio (tenant_id, obra_id, fe_code, familia, unidade, obra, estaca_km, contrato, data_coleta, data_ensaio, status)
                   values ('$T', '$O', 'FE07', 'concreto_portland', 'MPa', 'Obra', '1+000', 'CTR', '2026-12-01', '2026-12-01', 'em_coleta') returning id"
}
cilindro() { "${PSQL[@]}" -c "select id from public.concreto_cilindro where moldagem_id = '$1' and numero = $2"; }
liga() { echo "update public.concreto_cilindro set ficha_id = '$2', ficha_posicao = '$3' where id = '$1'"; }
corrige() { echo "select public.concreto_corrigir_moldagem('$1', 'Peça', '2026-12-01', null, ${3:-30}, null, null, '$2', 'teste de concorrência')"; }
cancela() { echo "select public.concreto_cancelar_moldagem('$1', 'teste de concorrência')"; }
espera() { # $1 descrição, $2 início, $3 fim
  confere "$1 (levou $(($3 - $2)) s)" "esperou" "$([ $(($3 - $2)) -ge 2 ] && echo esperou || echo "não esperou")"
}

# 3a. A ligação do cilindro 2 vem primeiro; a correção das idades (só o cilindro 1 muda) espera e depois é recusada: os dois estariam na mesma ficha com idades diferentes.
M="$(nova_moldagem)"; F="$(nova_ficha)"; C1="$(cilindro "$M" 1)"; C2="$(cilindro "$M" 2)"
"${PSQL[@]}" -c "$(liga "$C1" "$F" cp1)" >/dev/null
como_gestor "$(liga "$C2" "$F" cp2)" 4 >"$DIR/a" &
sleep 1; INI=$(date +%s)
R="$(como_gestor "$(corrige "$M" '{"1":10,"2":7}')" 0)"; FIM=$(date +%s)
wait
confere "ligar primeiro: a correção é recusada" "Os cilindros ligados à mesma ficha têm a mesma idade: corrija a idade dos dois juntos." "$R"
confere "ligar primeiro: a ligação passou" "ok" "$(cat "$DIR/a")"
espera "ligar primeiro: a correção esperou a outra transação" "$INI" "$FIM"
confere "ligar primeiro: as idades ficaram como estavam" "7,7" "$("${PSQL[@]}" -c "select string_agg(idade_prevista_dias::text, ',' order by numero) from public.concreto_cilindro where moldagem_id = '$M'")"

# 3b. A correção vem primeiro (muda só o cilindro 1, ligado sozinho à ficha); a ligação do cilindro 2 espera e é recusada: idade diferente.
M="$(nova_moldagem)"; F="$(nova_ficha)"; C1="$(cilindro "$M" 1)"; C2="$(cilindro "$M" 2)"
"${PSQL[@]}" -c "$(liga "$C1" "$F" cp1)" >/dev/null
como_gestor "$(corrige "$M" '{"1":10,"2":7}')" 4 >"$DIR/b" &
sleep 1; INI=$(date +%s)
R="$(como_gestor "$(liga "$C2" "$F" cp2)" 0)"; FIM=$(date +%s)
wait
confere "corrigir primeiro: a ligação é recusada" "Os cilindros de uma ficha são da mesma moldagem e da mesma idade." "$R"
confere "corrigir primeiro: a correção passou" "ok" "$(cat "$DIR/b")"
espera "corrigir primeiro: a ligação esperou a outra transação" "$INI" "$FIM"
confere "corrigir primeiro: o cilindro 2 segue solto" "-" "$("${PSQL[@]}" -c "select coalesce(ficha_id::text, '-') from public.concreto_cilindro where id = '$C2'")"

# 3c. O cancelamento vem primeiro; a ligação espera e é recusada (moldagem cancelada).
M="$(nova_moldagem)"; F="$(nova_ficha)"; C1="$(cilindro "$M" 1)"
como_gestor "$(cancela "$M")" 4 >"$DIR/c" &
sleep 1; INI=$(date +%s)
R="$(como_gestor "$(liga "$C1" "$F" cp1)" 0)"; FIM=$(date +%s)
wait
confere "cancelar primeiro: a ligação é recusada" "A moldagem está cancelada: o cilindro não recebe ligação nem idade nova." "$R"
confere "cancelar primeiro: o cancelamento passou" "ok" "$(cat "$DIR/c")"
espera "cancelar primeiro: a ligação esperou a outra transação" "$INI" "$FIM"
confere "cancelar primeiro: o cilindro segue solto" "-" "$("${PSQL[@]}" -c "select coalesce(ficha_id::text, '-') from public.concreto_cilindro where id = '$C1'")"

# 3d. A ligação vem primeiro; o cancelamento espera e é recusado (cilindro ligado a ficha aberta).
M="$(nova_moldagem)"; F="$(nova_ficha)"; C1="$(cilindro "$M" 1)"
como_gestor "$(liga "$C1" "$F" cp1)" 4 >"$DIR/d" &
sleep 1; INI=$(date +%s)
R="$(como_gestor "$(cancela "$M")" 0)"; FIM=$(date +%s)
wait
confere "ligar primeiro: o cancelamento é recusado" "Há cilindro ligado a uma ficha: solte o cilindro antes de cancelar a moldagem." "$R"
confere "ligar primeiro: a ligação passou" "ok" "$(cat "$DIR/d")"
espera "ligar primeiro: o cancelamento esperou a outra transação" "$INI" "$FIM"
confere "ligar primeiro: a moldagem não foi cancelada" "f" "$("${PSQL[@]}" -c "select (cancelada_em is not null)::text from public.concreto_moldagem where id = '$M'" | cut -c1-1)"

# 3e. Duas correções ao mesmo tempo (fck 31 e fck 32): as duas passam, uma depois da outra, e o histórico encadeia (o "depois" de uma é o "antes" da outra).
M="$(nova_moldagem)"
como_gestor "$(corrige "$M" '{"1":7,"2":7}' 31)" 0 >"$DIR/e1" &
como_gestor "$(corrige "$M" '{"1":7,"2":7}' 32)" 0 >"$DIR/e2" &
wait
confere "duas correções ao mesmo tempo: as duas passam" "ok ok" "$(cat "$DIR/e1") $(cat "$DIR/e2")"
confere "duas correções ao mesmo tempo: duas linhas de histórico" "2" "$("${PSQL[@]}" -c "select count(*) from public.concreto_moldagem_historico where moldagem_id = '$M'")"
confere "duas correções ao mesmo tempo: o histórico encadeia" "1" "$("${PSQL[@]}" -c "select count(*) from public.concreto_moldagem_historico a join public.concreto_moldagem_historico b on b.moldagem_id = a.moldagem_id and a.depois->'fck_mpa' = b.antes->'fck_mpa' where a.moldagem_id = '$M'")"

if [ "$FALHAS" -gt 0 ]; then echo "FALHOU: $FALHAS verificação(ões)."; exit 1; fi
echo "Todas as verificações passaram."
