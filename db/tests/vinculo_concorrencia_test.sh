#!/usr/bin/env bash
# Prova com DUAS conexões reais de que `definir_vinculo_projeto` e `definir_administrador_cliente` se enfileiram:
# a segunda chamada espera a primeira terminar e vê o estado que ela deixou (sem evento duplicado, sem história incoerente).
# Não usa a suíte em transação única (que não consegue ter duas sessões): grava de verdade num banco DESCARTÁVEL, já migrado
# (db/tools/migrate.sh), e apaga o que criou ao fim, EXCETO a linha do cliente fictício (apagar um cliente falha no banco:
# o gatilho de auditoria do próprio cliente aponta para ele). Fica um cliente vazio; use um banco descartável. Dados fictícios.
#
# Uso: db/tests/vinculo_concorrencia_test.sh postgresql://postgres:senha@host:5432/base_migrada
# (de dentro da imagem postgis, como o migrate_registro_test.sh, ou com psql local).
set -u
URL="${1:?informe a URL do banco descartável (com o nome da base)}"
PSQL=(psql "$URL" -X -q -v ON_ERROR_STOP=1 -At)

T=00000000-0000-0000-0000-00000000c0c1
P=00000000-0000-0000-0000-00000000c0c2
ADM=00000000-0000-0000-0000-00000000c0c3
ALVO=00000000-0000-0000-0000-00000000c0c4
ADM2=00000000-0000-0000-0000-00000000c0c5
FALHAS=0

claims() { # $1 = usuário
  printf '{"role":"authenticated","aud":"authenticated","sub":"%s","app_metadata":{"tenant_id":"%s"}}' "$1" "$T"
}
limpar() {
  # Cada comando na sua transação e a trilha por último: apagar usuário e projeto grava linhas de auditoria do gatilho.
  for sql in \
    "delete from public.projeto_membership where projeto_id = '$P'" \
    "delete from public.app_user where tenant_id = '$T'" \
    "delete from public.projeto where id = '$P'" \
    "delete from public.auditoria where tenant_id = '$T'" \
    "delete from public.tenant where id = '$T'"; do
    "${PSQL[@]}" -c "$sql" >/dev/null 2>&1 || true
  done
}
trap limpar EXIT
limpar

"${PSQL[@]}" <<SQL >/dev/null
insert into public.tenant (id, nome, slug, status) values ('$T', 'Cliente Concorrencia', 'cliente-concorrencia-teste', 'ativo') on conflict (id) do nothing;
insert into public.projeto (id, tenant_id, nome, codigo) values ('$P', '$T', 'Projeto Concorrencia', 'CONC');
insert into public.app_user (id, tenant_id, nome, email, is_tenant_admin) values
  ('$ADM', '$T', 'Admin Conc', 'adm.conc@exemplo.test', true),
  ('$ADM2', '$T', 'Admin Conc Dois', 'adm2.conc@exemplo.test', true),
  ('$ALVO', '$T', 'Alvo Conc', 'alvo.conc@exemplo.test', false);
SQL

# Sessão que segura a transação por $2 segundos depois de chamar $3.
sessao() { # $1 usuário, $2 segundos de espera antes do commit, $3 chamada SQL
  "${PSQL[@]}" <<SQL
begin;
set local role authenticated;
select set_config('request.jwt.claims', '$(claims "$1")', true);
$3;
select pg_sleep($2);
commit;
SQL
}

confere() { # $1 descrição, $2 esperado, $3 obtido
  if [ "$2" = "$3" ]; then echo "  ok   $1"; else echo "  ERRO $1: esperado '$2', obtido '$3'"; FALHAS=$((FALHAS + 1)); fi
}
eventos() { # tipos dos eventos do cliente, em ordem
  "${PSQL[@]}" -c "select coalesce(string_agg(depois->>'evento', ',' order by ts, id), '') from public.auditoria where tenant_id = '$T' and acao = 'EVENTO'"
}
zerar() {
  "${PSQL[@]}" -c "delete from public.auditoria where tenant_id = '$T'; delete from public.projeto_membership where projeto_id = '$P'; update public.app_user set is_tenant_admin = (id in ('$ADM', '$ADM2')) where tenant_id = '$T';" >/dev/null
}

echo "Cenário 1: duas inclusões simultâneas (gestor e leitor) no mesmo vínculo"
zerar
( sessao "$ADM" 3 "select * from public.definir_vinculo_projeto('$ALVO', '$P', 'gestor')" >/dev/null ) &
sleep 1
inicio=$(date +%s)
( sessao "$ADM" 0 "select * from public.definir_vinculo_projeto('$ALVO', '$P', 'leitor')" >/dev/null )
fim=$(date +%s)
wait
confere "a segunda esperou a primeira (pelo menos 1 s)" "sim" "$([ $((fim - inicio)) -ge 1 ] && echo sim || echo nao)"
confere "um 'incluído' e depois um 'papel alterado' (a segunda viu o estado da primeira)" "vinculo_projeto_incluido,vinculo_projeto_papel_alterado" "$(eventos)"
confere "o vínculo final é o da segunda" "leitor" "$("${PSQL[@]}" -c "select role from public.projeto_membership where user_id = '$ALVO' and projeto_id = '$P'")"
confere "o papel anterior do segundo evento é o da primeira chamada" "gestor" "$("${PSQL[@]}" -c "select depois->>'papel_antes' from public.auditoria where tenant_id = '$T' and depois->>'evento' = 'vinculo_projeto_papel_alterado'")"

echo "Cenário 2: duas retiradas simultâneas"
"${PSQL[@]}" -c "delete from public.auditoria where tenant_id = '$T'" >/dev/null
( sessao "$ADM" 3 "select * from public.definir_vinculo_projeto('$ALVO', '$P', null)" >/dev/null ) &
sleep 1
( sessao "$ADM" 0 "select * from public.definir_vinculo_projeto('$ALVO', '$P', null)" >/dev/null )
wait
confere "uma só retirada registrada (a segunda é 'sem mudança')" "vinculo_projeto_removido" "$(eventos)"
confere "sem vínculo no fim" "0" "$("${PSQL[@]}" -c "select count(*) from public.projeto_membership where user_id = '$ALVO' and projeto_id = '$P'")"

echo "Cenário 3: retirar junto com mudar o papel"
zerar
"${PSQL[@]}" -c "insert into public.projeto_membership (user_id, projeto_id, role) values ('$ALVO', '$P', 'gestor')" >/dev/null
( sessao "$ADM" 3 "select * from public.definir_vinculo_projeto('$ALVO', '$P', null)" >/dev/null ) &
sleep 1
( sessao "$ADM" 0 "select * from public.definir_vinculo_projeto('$ALVO', '$P', 'operador')" >/dev/null )
wait
confere "retirou e DEPOIS incluiu (a segunda viu o vínculo já retirado: é uma inclusão, não uma mudança de papel de quem já saiu)" "vinculo_projeto_removido,vinculo_projeto_incluido" "$(eventos)"

echo "Cenário 4: dois rebaixamentos simultâneos dos dois únicos administradores"
zerar
"${PSQL[@]}" -c "update public.app_user set cancelada_em = null where tenant_id = '$T'" >/dev/null
resultado_a=$(mktemp); resultado_b=$(mktemp)
( sessao "$ADM" 3 "select * from public.definir_administrador_cliente('$ADM2', false)" >"$resultado_a" 2>&1 ) &
sleep 1
( sessao "$ADM2" 0 "select * from public.definir_administrador_cliente('$ADM', false)" >"$resultado_b" 2>&1 ) || true
wait
confere "só um rebaixamento passou (o cliente nunca fica sem administrador)" "1" "$("${PSQL[@]}" -c "select count(*) from public.app_user where tenant_id = '$T' and is_tenant_admin")"
confere "um evento de rebaixamento" "administrador_rebaixado" "$(eventos)"
# A segunda chamada acorda já sem a marca de administrador (a primeira a retirou): é recusada por isso ou, se ainda fosse
# administrador, pela regra do último administrador ativo. Nos dois casos o cliente não fica sem ninguém.
confere "a segunda foi recusada (perdeu a marca ou seria o último administrador)" "sim" "$(grep -qE 'altera administradores|ficaria sem administrador ativo' "$resultado_b" && echo sim || echo nao)"
rm -f "$resultado_a" "$resultado_b"

if [ "$FALHAS" -eq 0 ]; then echo "vinculo_concorrencia_test: todos os cenários passaram."; else echo "vinculo_concorrencia_test: $FALHAS falha(s)."; exit 1; fi
