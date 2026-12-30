#!/usr/bin/env bash
# db/tools/copia-arquivos.sh — cópia diária e cifrada das fotos e anexos (armazenamento S3 do aplicativo)
# para uma pasta de outro servidor. Só lê a origem. Precisa de rclone 1.60 ou mais novo.
#
#   COPIA_ARQUIVOS_ORIGEM=origem:nome-do-bucket COPIA_ARQUIVOS_DESTINO=cofre: db/tools/copia-arquivos.sh
#
# Variáveis:
#   COPIA_ARQUIVOS_ORIGEM   obrigatória. Remoto do rclone e bucket (chave só de leitura).
#   COPIA_ARQUIVOS_DESTINO  obrigatória. Remoto do tipo `crypt`: a cópia fica sempre cifrada.
#   RCLONE_CONFIG           opcional. Arquivo de configuração do rclone; tem de ter modo 600.
#   COPIA_ARQUIVOS_REPO     opcional. dono/repositório: ao terminar bem, grava a data na variável
#                           COPIA_ARQUIVOS_ULTIMA, que o vigia diário confere (precisa do gh).
#
# No destino:
#   atual/                       igual à origem.
#   anteriores/AAAAMMDD-HHMMSS/  o que foi apagado ou trocado na origem desde a cópia anterior.
# `anteriores` sai com 14 dias. Somado o dia entre o apagamento e a cópia, nenhum arquivo apagado passa
# dos 15 dias que os Termos prometem.
#
# Se a origem tem menos da metade dos arquivos da cópia, o script recusa e a cópia não muda (bucket
# errado ou apagamento em massa). Depois de conferir a causa, rode com --aceitar-queda.
#
# A saída não mostra nome de arquivo nem de cliente, só contagens.
set -euo pipefail
umask 077

DIAS=14
AMOSTRA=20
FORA=(--exclude '/estrata/db-backups/**' --exclude '/db-backups/**')

sair() { echo "copia-arquivos: $1" >&2; exit "${2:-1}"; }

ACEITAR=0
case "${1:-}" in
  '') ;;
  --aceitar-queda) ACEITAR=1 ;;
  *) sair "uso: copia-arquivos.sh [--aceitar-queda]" 2 ;;
esac
[ -n "${COPIA_ARQUIVOS_ORIGEM:-}" ] || sair "defina COPIA_ARQUIVOS_ORIGEM" 2
[ -n "${COPIA_ARQUIVOS_DESTINO:-}" ] || sair "defina COPIA_ARQUIVOS_DESTINO" 2
command -v rclone >/dev/null || sair "rclone não encontrado"

CONFIG=$(rclone config file | tail -1)
[ "$(stat -Lc %a "$CONFIG" 2>/dev/null)" = "600" ] || sair "o arquivo de configuração do rclone precisa existir e ter modo 600"
rclone listremotes --long | grep -qE "^${COPIA_ARQUIVOS_DESTINO%%:*}:[[:space:]]+crypt$" || sair "o destino precisa ser um remoto cifrado (tipo crypt)"

exec 9>"$CONFIG.copia-arquivos.lock"
flock -n 9 || sair "outra cópia está em andamento"

TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT
DESTINO="${COPIA_ARQUIVOS_DESTINO%/}"
case "$DESTINO" in *:) ;; *) DESTINO="$DESTINO/" ;; esac

# O registro do rclone cita nomes de arquivo: fica só no temporário, e a falha mostra o passo.
rodar() { # $1 = passo; resto = comando do rclone
  local passo="$1"
  shift
  rclone "$@" >"$TMP/rclone.log" 2>&1 || sair "falhou: $passo"
}

# 1. Prazo: primeiro de tudo, para valer mesmo quando a cópia de hoje é recusada.
rodar "preparar a pasta" mkdir "${DESTINO}anteriores"
rclone lsf --dirs-only "${DESTINO}anteriores" >"$TMP/anteriores.txt" 2>/dev/null || sair "falhou: listar as versões anteriores"
LIMITE=$(date -u -d "$DIAS days ago" +%Y%m%d)
VENCIDAS=0
while IFS= read -r pasta; do
  [[ "$pasta" =~ ^([0-9]{8})-[0-9]{6}/$ ]] || continue
  [ "${BASH_REMATCH[1]}" -le "$LIMITE" ] || continue
  rodar "apagar versão vencida" purge "${DESTINO}anteriores/$pasta"
  VENCIDAS=$((VENCIDAS + 1))
done <"$TMP/anteriores.txt"

# 2. A origem parece inteira?
rodar "preparar a pasta" mkdir "${DESTINO}atual"
rclone lsf -R --files-only "${FORA[@]}" "$COPIA_ARQUIVOS_ORIGEM" >"$TMP/origem.txt" 2>/dev/null || sair "falhou: listar a origem"
rclone lsf -R --files-only "${DESTINO}atual" >"$TMP/atual.txt" 2>/dev/null || sair "falhou: listar a cópia"
ORIGEM=$(wc -l <"$TMP/origem.txt")
ATUAL=$(wc -l <"$TMP/atual.txt")
[ "$ORIGEM" -gt 0 ] || sair "a origem está vazia; a cópia não mudou"
if [ "$ACEITAR" = 0 ] && [ $((ORIGEM * 2)) -lt "$ATUAL" ]; then
  sair "a origem tem menos da metade dos arquivos da cópia ($ORIGEM de $ATUAL); a cópia não mudou"
fi

# 3. Copia. O que sai de `atual` vai para `anteriores`.
rodar "copiar" sync "${FORA[@]}" --use-server-modtime \
  --backup-dir "${DESTINO}anteriores/$(date -u +%Y%m%d-%H%M%S)" "$COPIA_ARQUIVOS_ORIGEM" "${DESTINO}atual"

# 4. Confere: todos os arquivos listados chegaram com o mesmo tamanho, e uma amostra abre e é igual, byte a byte.
rodar "conferir os tamanhos" check --one-way --size-only --files-from-raw "$TMP/origem.txt" "$COPIA_ARQUIVOS_ORIGEM" "${DESTINO}atual"
shuf -n "$AMOSTRA" "$TMP/origem.txt" >"$TMP/amostra.txt"
rodar "conferir a amostra" check --one-way --download --files-from-raw "$TMP/amostra.txt" "$COPIA_ARQUIVOS_ORIGEM" "${DESTINO}atual"

if [ -n "${COPIA_ARQUIVOS_REPO:-}" ]; then
  gh variable set COPIA_ARQUIVOS_ULTIMA --repo "$COPIA_ARQUIVOS_REPO" --body "$(date -u +%Y-%m-%dT%H:%M:%SZ)" >/dev/null 2>&1 \
    || sair "a cópia terminou, mas o sinal para o vigia falhou"
fi
echo "copia-arquivos: ok $(date -u +%Y-%m-%dT%H:%M:%SZ), $ORIGEM arquivo(s), $(wc -l <"$TMP/amostra.txt") conferido(s) por inteiro, $VENCIDAS versão(ões) vencida(s) apagada(s)."
