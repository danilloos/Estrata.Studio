#!/usr/bin/env bash
# db/tests/copia_arquivos_test.sh — testa db/tools/copia-arquivos.sh com pastas temporárias no lugar do
# armazenamento e arquivos inventados. Precisa de rclone 1.60 ou mais novo. Não usa rede.
#
#   bash db/tests/copia_arquivos_test.sh
#
# Código de saída 0 = todos os cenários passaram.
set -uo pipefail

cd "$(dirname "$0")/../.."
SCRIPT="$PWD/db/tools/copia-arquivos.sh"
command -v rclone >/dev/null || { echo "copia_arquivos_test: precisa do rclone" >&2; exit 2; }
T=$(mktemp -d)
trap 'rm -rf "$T"' EXIT
FALHAS=0
ok() { echo "  ok   - $1"; }
falha() { echo "  FALHA - $1"; FALHAS=$((FALHAS + 1)); }
confere() { if eval "$2"; then ok "$1"; else falha "$1"; fi; }

export RCLONE_CONFIG="$T/rclone.conf"
SENHA=$(rclone obscure "senha-inventada")
cat >"$RCLONE_CONFIG" <<CONF
[origem]
type = alias
remote = $T/origem

[cofre]
type = crypt
remote = $T/cofre
password = $SENHA

[semcifra]
type = alias
remote = $T/semcifra
CONF
chmod 600 "$RCLONE_CONFIG"
export COPIA_ARQUIVOS_ORIGEM="origem:" COPIA_ARQUIVOS_DESTINO="cofre:"

rodar() { bash "$SCRIPT" "$@" >"$T/saida.txt" 2>&1; }
no_cofre() { rclone lsf -R --files-only "cofre:$1" 2>/dev/null | sort; }

mkdir -p "$T/origem/campo-fotos/cliente-a" "$T/origem/nfe-anexos/cliente-b" "$T/origem/estrata/db-backups" "$T/origem/db-backups" "$T/cofre"
for i in 1 2 3 4 5 6; do echo "foto inventada $i" >"$T/origem/campo-fotos/cliente-a/foto-$i.jpg"; done
echo "nota inventada" >"$T/origem/nfe-anexos/cliente-b/nota ção.pdf"
echo "dump" >"$T/origem/estrata/db-backups/x.dump.age"
echo "dump" >"$T/origem/db-backups/y.dump.age"

echo "1. Primeira cópia"
rodar; r=$?
confere "termina bem" "[ $r -eq 0 ]"
confere "os 7 arquivos estão na cópia" "[ \$(no_cofre atual | wc -l) -eq 7 ]"
confere "a cópia do banco fica de fora" "! no_cofre atual | grep -q db-backups"
confere "o conteúdo volta igual" "[ \"\$(rclone cat 'cofre:atual/campo-fotos/cliente-a/foto-1.jpg')\" = 'foto inventada 1' ]"
confere "nada fica legível no disco" "! grep -rqE 'inventada' '$T/cofre' && ! find '$T/cofre' | grep -qE 'foto|cliente|nota'"
confere "a saída não mostra nome de arquivo nem de cliente" "! grep -qE 'foto-|cliente-|nota' '$T/saida.txt'"

echo "2. Arquivo apagado e arquivo trocado na origem"
rm "$T/origem/campo-fotos/cliente-a/foto-1.jpg"
echo "foto trocada, maior que antes" >"$T/origem/campo-fotos/cliente-a/foto-2.jpg"
rodar; r=$?
confere "termina bem" "[ $r -eq 0 ]"
confere "o apagado sai da cópia atual" "! no_cofre atual | grep -q foto-1.jpg"
confere "o apagado e o trocado ficam em anteriores" "[ \$(no_cofre anteriores | grep -cE 'foto-(1|2).jpg') -eq 2 ]"
confere "a cópia atual tem a versão nova" "rclone cat 'cofre:atual/campo-fotos/cliente-a/foto-2.jpg' | grep -q trocada"

echo "3. Prazo de 15 dias"
velha=$(date -u -d '14 days ago' +%Y%m%d)-010101
nova=$(date -u -d '13 days ago' +%Y%m%d)-010101
echo a | rclone rcat "cofre:anteriores/$velha/campo-fotos/v.jpg"
echo a | rclone rcat "cofre:anteriores/$nova/campo-fotos/n.jpg"
echo a | rclone rcat "cofre:anteriores/outra-pasta/x.jpg"
rodar; r=$?
confere "termina bem" "[ $r -eq 0 ]"
confere "a de 14 dias sai (o dia de espera até a cópia conta)" "! no_cofre anteriores | grep -q '$velha'"
confere "a de 13 dias fica" "no_cofre anteriores | grep -q '$nova'"
confere "pasta com outro nome não é tocada" "no_cofre anteriores | grep -q outra-pasta"

echo "4. Origem com muito menos arquivos"
mkdir "$T/guardado"
mv "$T/origem/campo-fotos" "$T/guardado/"
echo a | rclone rcat "cofre:anteriores/$velha/campo-fotos/v.jpg"
rodar; r=$?
confere "recusa" "[ $r -ne 0 ] && grep -q 'menos da metade' '$T/saida.txt'"
confere "a cópia atual não muda" "[ \$(no_cofre atual | wc -l) -eq 6 ]"
confere "o prazo é cumprido mesmo assim" "! no_cofre anteriores | grep -q '$velha'"
rodar --aceitar-queda; r=$?
confere "com --aceitar-queda, copia" "[ $r -eq 0 ] && [ \$(no_cofre atual | wc -l) -eq 1 ]"
mv "$T/origem/nfe-anexos" "$T/guardado/"
rodar --aceitar-queda; r=$?
confere "origem vazia é recusada sempre" "[ $r -ne 0 ] && [ \$(no_cofre atual | wc -l) -eq 1 ]"
mv "$T/guardado/campo-fotos" "$T/guardado/nfe-anexos" "$T/origem/"

echo "5. Recusas de configuração"
COPIA_ARQUIVOS_DESTINO="semcifra:" rodar; r=$?
confere "destino sem cifra" "[ $r -ne 0 ] && grep -q 'cifrado' '$T/saida.txt' && [ ! -e '$T/semcifra' ]"
chmod 644 "$RCLONE_CONFIG"
rodar; r=$?
confere "configuração legível por outros" "[ $r -ne 0 ] && grep -q '600' '$T/saida.txt'"
chmod 600 "$RCLONE_CONFIG"
COPIA_ARQUIVOS_ORIGEM="" rodar; r=$?
confere "origem não informada" "[ $r -eq 2 ]"

echo "6. Sinal para o vigia"
mkdir "$T/bin"
printf '#!/usr/bin/env bash\necho "$@" >>"%s/gh.txt"\n' "$T" >"$T/bin/gh"
chmod +x "$T/bin/gh"
PATH="$T/bin:$PATH" COPIA_ARQUIVOS_REPO="dono/repo" rodar; r=$?
confere "ao terminar bem, grava a data no repositório" "[ $r -eq 0 ] && grep -q \"variable set COPIA_ARQUIVOS_ULTIMA --repo dono/repo --body \$(date -u +%Y)\" '$T/gh.txt'"
rm "$T/gh.txt"
PATH="$T/bin:$PATH" COPIA_ARQUIVOS_REPO="dono/repo" COPIA_ARQUIVOS_ORIGEM="inexistente:" rodar; r=$?
confere "com falha, não grava" "[ $r -ne 0 ] && [ ! -e '$T/gh.txt' ]"

if [ "$FALHAS" -eq 0 ]; then echo "copia_arquivos_test: todos os cenários passaram."; else echo "copia_arquivos_test: $FALHAS verificação(ões) falharam."; fi
exit $((FALHAS > 0))
