#!/usr/bin/env bash
# db/tests/producao_scripts_test.sh — testa os scripts de db/tools/producao-*.sh com dublês de
# curl, psql e migrate.sh (db/tests/fixtures/producao/). Não toca em banco nem em rede.
#
#   bash db/tests/producao_scripts_test.sh
#
# Código de saída 0 = todos os cenários passaram. Só dados fictícios.
set -uo pipefail

cd "$(dirname "$0")/../.."
REPO=$(pwd)
FIX="$REPO/db/tests/fixtures/producao"
PONTO=db/tools/producao-ponto-restauracao.sh
RECARGA=db/tools/producao-recarregar-dados.sh
CONFERIR=db/tools/producao-conferir.sh
MASCARAR=db/tools/producao-mascarar.sh
TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT
FALHAS=0

ok() { echo "  ok   - $1"; }
falha() { echo "  FALHA - $1"; FALHAS=$((FALHAS + 1)); }
rc_zero() { if [ "$2" -eq 0 ]; then ok "$1"; else falha "$1 (código $2, esperado 0)"; fi; }
rc_erro() { if [ "$2" -ne 0 ]; then ok "$1"; else falha "$1 (código 0, esperado diferente de 0)"; fi; }
contem() { if grep -qF -- "$3" <<<"$2"; then ok "$1"; else falha "$1 (faltou '$3')"; fi; }
nao_contem() { if grep -qF -- "$3" <<<"$2"; then falha "$1 (apareceu '$3')"; else ok "$1"; fi; }

for f in "$PONTO" "$RECARGA" "$CONFERIR" "$MASCARAR"; do
  [ -f "$f" ] || { echo "FALHA - $f não existe"; exit 1; }
done

SEGREDO_API="chave-ficticia-AbC123xyz"
SEGREDO_URL="postgresql://dono_ficticio:senha-ficticia-Q9@ep-ficticio-123.exemplo.invalid/banco_ficticio?sslmode=require"

novo_duble() { # cria um diretório de dublê limpo e devolve o caminho
  local d
  d=$(mktemp -d -p "$TMP")
  echo '{"branches":[{"id":"br-main","name":"main"}]}' >"$d/ramos.json"
  echo "$d"
}
# Roda um script com os dublês na frente do PATH. Saída em $OUT, código em $RC.
rodar() { # $1 = dir do dublê; demais = comando
  local d=$1
  shift
  OUT=$(env DUBLE_DIR="$d" PATH="$FIX:$PATH" NEON_API_KEY="$SEGREDO_API" NEON_PROJECT_ID="proj-ficticio" \
    NEON_BRANCH_ID="br-main" NEON_DATABASE="banco_ficticio" DATABASE_URL="$SEGREDO_URL" \
    MIGRATE_CMD="$FIX/migrate" GITHUB_OUTPUT="$d/saida.txt" PRODUCAO_ESTADO="$d/estado" PONTO_DATA="20261216" \
    "$@" 2>&1)
  RC=$?
}

echo "== ponto de restauração"
D=$(novo_duble)
rodar "$D" bash "$PONTO" 0199
rc_zero "cria o ponto" "$RC"
contem "nome antes-<versão>-<data>" "$OUT" "antes-0199-20261216"
if [ "$(grep -c '^POST ' "$D/chamadas.log")" = "1" ]; then ok "uma única criação (POST)"; else falha "esperava 1 POST"; fi
contem "corpo: nome do ramo" "$(cat "$D/corpos.log")" '"name":"antes-0199-20261216"'
contem "corpo: pai é o ramo de produção" "$(cat "$D/corpos.log")" '"parent_id":"br-main"'
contem "corpo: sem computação (endpoints vazio)" "$(cat "$D/corpos.log")" '"endpoints":[]'
contem "grava o nome na saída do passo" "$(cat "$D/saida.txt")" "ponto=antes-0199-20261216"
nao_contem "chave não aparece na saída" "$OUT" "$SEGREDO_API"
nao_contem "chave não vai na linha de comando do curl" "$(cat "$D/chamadas.log")" "$SEGREDO_API"
contem "chave chega ao curl só por -K -" "$(cat "$D/stdin.log")" "$SEGREDO_API"
# a listagem de conferência vem DEPOIS da criação
ordem=$(grep -nE '^(GET|POST) ' "$D/chamadas.log" | cut -d: -f2 | cut -d' ' -f1 | paste -sd' ' -)
if [ "$ordem" = "GET POST GET" ]; then ok "ordem: lista, cria, confere ($ordem)"; else falha "ordem das chamadas: $ordem"; fi

D=$(novo_duble)
echo '{"branches":[{"id":"br-main","name":"main"},{"id":"br-x","name":"antes-0199-20261216"}]}' >"$D/ramos.json"
rodar "$D" bash "$PONTO" 0199
rc_erro "aborta se o ponto já existe" "$RC"
if grep -q '^POST ' "$D/chamadas.log" 2>/dev/null; then falha "não podia criar quando já existe"; else ok "nada criado quando já existe"; fi
contem "mensagem diz que já existe" "$OUT" "já existe"

D=$(novo_duble)
echo 500 >"$D/post_codigo"
rodar "$D" bash "$PONTO" 0199
rc_erro "falha se a API recusa a criação" "$RC"
nao_contem "chave não aparece no erro" "$OUT" "$SEGREDO_API"

D=$(novo_duble)
touch "$D/nao_persiste"
rodar "$D" bash "$PONTO" 0199
rc_erro "falha se o ramo não aparece na conferência" "$RC"

D=$(novo_duble)
rodar "$D" bash "$PONTO" abc
rc_erro "recusa versão inválida" "$RC"
if [ -f "$D/chamadas.log" ]; then falha "versão inválida não pode chamar a API"; else ok "versão inválida não chama a API"; fi

D=$(novo_duble)
rodar "$D" env -u NEON_API_KEY bash "$PONTO" 0199
rc_erro "recusa sem chave de API" "$RC"

echo "== recarga do Data API"
D=$(novo_duble)
rodar "$D" bash "$RECARGA"
rc_zero "recarrega com HTTP 200" "$RC"
contem "PATCH no caminho do Data API" "$(cat "$D/chamadas.log")" "PATCH /projects/proj-ficticio/branches/br-main/data-api/banco_ficticio"
nao_contem "chave não aparece na saída" "$OUT" "$SEGREDO_API"
nao_contem "chave não vai na linha de comando" "$(cat "$D/chamadas.log")" "$SEGREDO_API"
D=$(novo_duble)
echo 500 >"$D/patch_codigo"
rodar "$D" bash "$RECARGA"
rc_erro "falha se a API não responde 2xx" "$RC"
D=$(novo_duble)
echo 404 >"$D/patch_codigo"
rodar "$D" bash "$RECARGA"
rc_erro "falha com 404" "$RC"

echo "== conferir os pendentes (só leitura)"
D=$(novo_duble)
printf 'migrate: dry-run: nada será aplicado nem gravado.\n→ 0197_vw_aplicacao_lote (dry-run: seria aplicada)\n→ 0198_obra_contrato (dry-run: seria aplicada)\n→ 0199_exemplo (dry-run: seria aplicada)\nmigrate: dry-run: 3 migration(s) seriam aplicada(s).\n' >"$D/migrate.out"
rodar "$D" bash "$CONFERIR" pendentes 0199
rc_zero "lista termina na versão digitada" "$RC"
contem "chamou o migrate com --dry-run" "$(cat "$D/migrate.args")" "--dry-run"
contem "saída: primeira pendente" "$(cat "$D/saida.txt")" "primeira=0197"
contem "saída: há pendentes" "$(cat "$D/saida.txt")" "pendentes=sim"
if [ -f "$D/chamadas.log" ]; then falha "conferir não pode chamar a API"; else ok "conferir não chama curl"; fi
nao_contem "URL do banco não aparece" "$OUT" "senha-ficticia"

rodar "$D" bash "$CONFERIR" pendentes 0198
rc_erro "recusa versão diferente da última pendente" "$RC"
contem "mensagem cita as duas versões" "$OUT" "0199"
rodar "$D" bash "$CONFERIR" pendentes abc
rc_erro "recusa versão inválida" "$RC"

D=$(novo_duble)
printf 'migrate: dry-run: nada será aplicado nem gravado.\nmigrate: dry-run: 0 migration(s) seriam aplicada(s).\n' >"$D/migrate.out"
rodar "$D" bash "$CONFERIR" pendentes 0199
rc_zero "sem pendente: termina sem erro" "$RC"
contem "sem pendente: aviso" "$OUT" "::warning::"
contem "sem pendente: pendentes=nao" "$(cat "$D/saida.txt")" "pendentes=nao"

D=$(novo_duble)
echo "→ 0199_exemplo (dry-run: seria aplicada)" >"$D/migrate.out"
echo 1 >"$D/migrate.rc"
rodar "$D" bash "$CONFERIR" pendentes 0199
rc_erro "falha se o dry-run falha" "$RC"

echo "== conferência antes e depois (só leitura)"
D=$(novo_duble)
echo 41 >"$D/auditoria_atual"
rodar "$D" bash "$CONFERIR" antes
rc_zero "antes: conta a trilha" "$RC"
contem "antes: imprime só o número" "$OUT" "41"
nao_contem "antes: sem URL na saída" "$OUT" "ep-ficticio"
echo 0199 >"$D/versao"
rodar "$D" bash "$CONFERIR" depois 0199
rc_zero "depois: versão e contagem iguais" "$RC"
echo 0198 >"$D/versao"
rodar "$D" bash "$CONFERIR" depois 0199
rc_erro "depois: versão registrada diferente da digitada" "$RC"
echo 0199 >"$D/versao"
echo 42 >"$D/auditoria_atual"
rodar "$D" bash "$CONFERIR" depois 0199
rc_zero "depois: trilha cresceu (uso normal) só avisa" "$RC"
contem "depois: aviso de crescimento" "$OUT" "cresceu"
echo 40 >"$D/auditoria_atual"
rodar "$D" bash "$CONFERIR" depois 0199
rc_erro "depois: trilha diminuiu é erro" "$RC"
contem "depois: mostra os dois números" "$OUT" "41"
semescrita=$(grep -viE '^[[:space:]]*select ' "$D/sql.log" | grep -v '^$' || true)
if [ -z "$semescrita" ]; then ok "todo SQL enviado é select"; else falha "SQL que não é select: $semescrita"; fi
D=$(novo_duble)
rodar "$D" bash "$CONFERIR" depois 0199
rc_erro "depois sem 'antes' gravado: recusa" "$RC"

echo "== máscara"
D=$(novo_duble)
rodar "$D" bash "$MASCARAR"
rc_zero "gera máscaras" "$RC"
contem "mascara o endereço do servidor" "$OUT" "::add-mask::ep-ficticio-123.exemplo.invalid"
contem "mascara o usuário" "$OUT" "::add-mask::dono_ficticio"
contem "mascara o nome do banco" "$OUT" "::add-mask::banco_ficticio"
nao_contem "não imprime a senha" "$OUT" "senha-ficticia"

echo
if [ "$FALHAS" -eq 0 ]; then echo "producao_scripts_test: todos os cenários passaram."; else echo "producao_scripts_test: $FALHAS falha(s)."; fi
exit "$FALHAS"
