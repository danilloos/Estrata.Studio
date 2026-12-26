#!/usr/bin/env bash
# Prova com várias conexões reais ao mesmo tempo de que o código do testemunho (CPA-0001..., desde a 0233) não repete nem pula número:
# N inserções simultâneas na mesma concessão devem receber exatamente CPA-0001 a CPA-000N, uma cada. A suíte em transação única
# (rls_isolation_test.sql) não consegue ter duas sessões; este script grava de verdade num banco DESCARTÁVEL, já migrado
# (db/tools/migrate.sh), e apaga o que criou ao fim, EXCETO a linha do cliente fictício (apagar um cliente falha no banco:
# o gatilho de auditoria do próprio cliente aponta para ele). Fica um cliente vazio; use um banco descartável. Dados fictícios.
#
# Uso: db/tests/testemunho_contador_concorrencia_test.sh postgresql://postgres:senha@host:5432/base_migrada [N]
# (de dentro da imagem postgis, como o migrate_registro_test.sh, ou com psql local).
set -u
URL="${1:?informe a URL do banco descartável (com o nome da base)}"
N="${2:-20}"
PSQL=(psql "$URL" -X -q -v ON_ERROR_STOP=1 -At)

T=00000000-0000-0000-0000-00000000c0d1
P=00000000-0000-0000-0000-00000000c0d2
FALHAS=0

limpar() {
  # Cada comando na sua transação e a trilha por último: apagar sondagem e projeto grava linhas de auditoria do gatilho.
  for sql in \
    "delete from public.sondagem where projeto_id = '$P'" \
    "delete from public.projeto where id = '$P'" \
    "delete from public.auditoria where tenant_id = '$T'" \
    "delete from public.tenant where id = '$T'"; do
    "${PSQL[@]}" -c "$sql" >/dev/null 2>&1 || true
  done
}
trap limpar EXIT
limpar

"${PSQL[@]}" >/dev/null <<SQL
insert into public.tenant (id, nome, slug, status) values ('$T', 'Cliente Contador', 'cliente-contador-teste', 'ativo') on conflict (id) do nothing;
insert into public.projeto (id, tenant_id, nome, codigo) values ('$P', '$T', 'Projeto Contador', 'CONTADOR');
SQL

# N sessões ao mesmo tempo, cada uma com a sua transação, gravando um testemunho na mesma concessão.
for _ in $(seq 1 "$N"); do
  "${PSQL[@]}" -c "insert into public.sondagem (tenant_id, projeto_id, codigo, tipo, prof_final_m, geom)
                   values ('$T', '$P', 'ignorado', 'testemunho', 1, ST_SetSRID(ST_MakePoint(-39.0, -9.5), 4326))" >/dev/null &
done
wait

confere() { # $1 descrição, $2 esperado, $3 obtido
  if [ "$2" = "$3" ]; then echo "  ok   $1"; else echo "  ERRO $1: esperado '$2', obtido '$3'"; FALHAS=$((FALHAS + 1)); fi
}

ESPERADO="$(for i in $(seq 1 "$N"); do printf 'CPA-%04d\n' "$i"; done | paste -sd, -)"
OBTIDO="$("${PSQL[@]}" -c "select string_agg(codigo, ',' order by codigo) from public.sondagem where projeto_id = '$P'")"
confere "$N gravações simultâneas recebem CPA-0001 a CPA-$(printf '%04d' "$N"), sem repetir e sem pular" "$ESPERADO" "$OBTIDO"
confere "o contador da concessão parou em $N" "$N" "$("${PSQL[@]}" -c "select ultimo from public.testemunho_contador where projeto_id = '$P'")"

if [ "$FALHAS" -gt 0 ]; then echo "FALHOU: $FALHAS verificação(ões)."; exit 1; fi
echo "Todas as verificações passaram."
