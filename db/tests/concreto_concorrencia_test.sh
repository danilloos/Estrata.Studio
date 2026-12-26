#!/usr/bin/env bash
# Prova com várias conexões reais ao mesmo tempo de que o código da moldagem de concreto (CPC-0001...) e o número do cilindro
# (1, 2, 3...) não repetem nem pulam: N moldagens simultâneas na mesma concessão recebem exatamente CPC-0001 a CPC-000N, uma cada;
# N cilindros simultâneos na mesma moldagem recebem os números 1 a N. A suíte em transação única (rls_isolation_test.sql) não
# consegue ter duas sessões; este script grava de verdade num banco DESCARTÁVEL, já migrado (até a 0234), e apaga o que criou ao
# fim, EXCETO a linha do cliente fictício (apagar um cliente falha no banco: o gatilho de auditoria do próprio cliente aponta para
# ele). Fica um cliente vazio; use um banco descartável. Dados fictícios. N no máximo 50 (teto de cilindros por moldagem).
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
FALHAS=0

limpar() {
  # Cada comando na sua transação e a trilha por último: apagar moldagem, obra e projeto grava linhas de auditoria do gatilho.
  for sql in \
    "delete from public.concreto_cilindro where projeto_id = '$P'" \
    "delete from public.concreto_moldagem where projeto_id = '$P'" \
    "delete from public.obra where id = '$O'" \
    "delete from public.projeto where id = '$P'" \
    "delete from public.auditoria where tenant_id = '$T'" \
    "delete from public.tenant where id = '$T'"; do
    "${PSQL[@]}" -c "$sql" >/dev/null 2>&1 || true
  done
}
trap limpar EXIT
limpar

"${PSQL[@]}" >/dev/null <<SQL
insert into public.tenant (id, nome, slug, status) values ('$T', 'Cliente Concreto', 'cliente-concreto-teste', 'ativo') on conflict (id) do nothing;
insert into public.projeto (id, tenant_id, nome, codigo) values ('$P', '$T', 'Projeto Concreto', 'CONCRETO');
insert into public.obra (id, tenant_id, projeto_id, nome, codigo, status) values ('$O', '$T', '$P', 'Obra Concreto', 'CONCRETO', 'ativo');
SQL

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

if [ "$FALHAS" -gt 0 ]; then echo "FALHOU: $FALHAS verificação(ões)."; exit 1; fi
echo "Todas as verificações passaram."
