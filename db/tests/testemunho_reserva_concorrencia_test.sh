#!/usr/bin/env bash
# Prova com várias conexões reais ao mesmo tempo de que a reserva de códigos de testemunho (0231) não repete nem pula número, mesmo
# misturada com o cadastro de testemunho: N sessões reservam K códigos cada e outras N cadastram um testemunho, tudo na mesma concessão.
# Esperado: os N*K códigos reservados e os N códigos dos testemunhos formam CPA-0001 a CPA-(N*K+N) (0233), cada um uma vez só.
# A suíte em transação única (rls_isolation_test.sql) não consegue ter duas sessões; este script grava de verdade num banco DESCARTÁVEL,
# já migrado (db/tools/migrate.sh), como usuário comum (papel authenticated, operador da concessão), e apaga o que criou ao fim,
# EXCETO a linha do cliente fictício (apagar um cliente falha: o gatilho de auditoria do próprio cliente aponta para ele). Fica um
# cliente vazio; use um banco descartável. Dados fictícios.
#
# Uso: db/tests/testemunho_reserva_concorrencia_test.sh postgresql://postgres:senha@host:5432/base_migrada [N] [K]
# (de dentro da imagem postgis, como o migrate_registro_test.sh, ou com psql local).
set -u
URL="${1:?informe a URL do banco descartável (com o nome da base)}"
N="${2:-12}"
K="${3:-5}"
PSQL=(psql "$URL" -X -q -v ON_ERROR_STOP=1 -At)

T=00000000-0000-0000-0000-00000000c0e1
P=00000000-0000-0000-0000-00000000c0e2
U=00000000-0000-0000-0000-00000000c0e3
FALHAS=0

limpar() {
  # Cada comando na sua transação e a trilha por último: apagar sondagem e projeto grava linhas de auditoria do gatilho.
  # A reserva não se apaga à mão (gatilho de guarda): sai em cascata junto com o projeto.
  for sql in \
    "delete from public.sondagem where projeto_id = '$P'" \
    "delete from public.projeto where id = '$P'" \
    "delete from public.auditoria where tenant_id = '$T'" \
    "delete from public.app_user where id = '$U'" \
    "delete from public.tenant where id = '$T'"; do
    "${PSQL[@]}" -c "$sql" >/dev/null 2>&1 || true
  done
}
trap limpar EXIT
limpar

"${PSQL[@]}" >/dev/null <<SQL
insert into public.tenant (id, nome, slug, status) values ('$T', 'Cliente Reserva', 'cliente-reserva-teste', 'ativo') on conflict (id) do nothing;
insert into public.projeto (id, tenant_id, nome, codigo) values ('$P', '$T', 'Projeto Reserva', 'RESERVA');
insert into public.app_user (id, tenant_id, nome, email, is_tenant_admin) values ('$U', '$T', 'Operador Reserva', 'reserva@exemplo.test', false);
insert into public.projeto_membership (user_id, projeto_id, role) values ('$U', '$P', 'operador');
SQL

CLAIMS="{\"role\":\"authenticated\",\"aud\":\"authenticated\",\"sub\":\"$U\",\"app_metadata\":{\"tenant_id\":\"$T\"}}"

for _ in $(seq 1 "$N"); do
  # Reserva como operador (papel authenticated, claims da sessão).
  "${PSQL[@]}" -c "begin; set local role authenticated; select set_config('request.jwt.claims', '$CLAIMS', true);
                   select count(*) from public.testemunho_reservar_codigos('$P', $K); commit;" >/dev/null &
  # Cadastro de testemunho ao mesmo tempo (o código nasce no gatilho da 0225).
  "${PSQL[@]}" -c "insert into public.sondagem (tenant_id, projeto_id, codigo, tipo, prof_final_m, geom)
                   values ('$T', '$P', 'ignorado', 'testemunho', 1, ST_SetSRID(ST_MakePoint(-39.0, -9.5), 4326))" >/dev/null &
done
wait

confere() { # $1 descrição, $2 esperado, $3 obtido
  if [ "$2" = "$3" ]; then echo "  ok   $1"; else echo "  ERRO $1: esperado '$2', obtido '$3'"; FALHAS=$((FALHAS + 1)); fi
}

TOTAL=$((N * K + N))
ESPERADO="$(for i in $(seq 1 "$TOTAL"); do printf 'CPA-%04d\n' "$i"; done | sort | paste -sd, -)"
OBTIDO="$("${PSQL[@]}" -c "select string_agg(c, ',' order by c) from (
  select codigo as c from public.testemunho_codigo_reserva where projeto_id = '$P'
  union all select codigo from public.sondagem where projeto_id = '$P') x")"
confere "$((N * K)) códigos reservados e $N testemunhos cadastrados ao mesmo tempo ocupam CPA-0001 a CPA-$(printf '%04d' "$TOTAL"), sem repetir e sem pular" "$ESPERADO" "$OBTIDO"
confere "o contador da concessão parou em $TOTAL" "$TOTAL" "$("${PSQL[@]}" -c "select ultimo from public.testemunho_contador where projeto_id = '$P'")"
confere "cada chamada de reserva é um lote de $K" "$N" "$("${PSQL[@]}" -c "select count(distinct lote_id) from public.testemunho_codigo_reserva where projeto_id = '$P'")"

# Parte 2 (consumo do código reservado): M cadastros ao mesmo tempo com o MESMO código de uma reserva livre. Só um pode passar; os demais
# recebem 23514 ("já foi usado"); a reserva fica usada uma vez só e o contador não anda.
M="${4:-8}"
COD="$("${PSQL[@]}" -c "begin; set local role authenticated; select set_config('request.jwt.claims', '$CLAIMS', true);
                         select codigo from public.testemunho_reservar_codigos('$P', 1); commit;" | grep -E '^CPA-' | head -1)"
CONTADOR_ANTES="$("${PSQL[@]}" -c "select ultimo from public.testemunho_contador where projeto_id = '$P'")"
DIR="$(mktemp -d)"
for i in $(seq 1 "$M"); do
  ( if "${PSQL[@]}" -c "insert into public.sondagem (tenant_id, projeto_id, codigo, tipo, prof_final_m, geom)
                        values ('$T', '$P', '$COD', 'testemunho', 1, ST_SetSRID(ST_MakePoint(-39.0, -9.5), 4326))" >/dev/null 2>"$DIR/$i.err"; then
      echo ok >"$DIR/$i.res"; else echo erro >"$DIR/$i.res"; fi ) &
done
wait
confere "dos $M cadastros simultâneos com o código reservado $COD, só 1 passa" "1" "$(cat "$DIR"/*.res | grep -c '^ok$')"
confere "os outros $((M - 1)) recebem a recusa de código já usado" "$((M - 1))" "$(cat "$DIR"/*.err | grep -c 'já foi usado')"
confere "a reserva fica usada por uma sondagem só, com esse código" "1" "$("${PSQL[@]}" -c "select count(*) from public.testemunho_codigo_reserva r join public.sondagem s on s.id = r.sondagem_id where r.projeto_id = '$P' and r.codigo = '$COD' and s.codigo = '$COD'")"
confere "existe uma sondagem só com o código $COD" "1" "$("${PSQL[@]}" -c "select count(*) from public.sondagem where projeto_id = '$P' and codigo = '$COD'")"
confere "o contador não andou com o consumo" "$CONTADOR_ANTES" "$("${PSQL[@]}" -c "select ultimo from public.testemunho_contador where projeto_id = '$P'")"
rm -rf "$DIR"

if [ "$FALHAS" -gt 0 ]; then echo "FALHOU: $FALHAS verificação(ões)."; exit 1; fi
echo "Todas as verificações passaram."
