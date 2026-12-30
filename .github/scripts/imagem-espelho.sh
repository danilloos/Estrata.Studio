#!/usr/bin/env bash
# Baixa cada imagem do espelho no GitHub (ghcr.io/<dono>/estrata-espelho/<nome>:<versão>) e a marca com o nome
# original; se o espelho faltar, baixa do serviço original (Docker Hub). Nunca faz login: o espelho é público.
#
#   imagem-espelho.sh <imagem> [<imagem>...]     ex.: postgis/postgis:17-3.5
#   imagem-espelho.sh --lista <arquivo>          uma imagem por linha (# comentário e linha vazia são ignorados)
#
# Dono do espelho: ESPELHO_DONO, senão GITHUB_REPOSITORY_OWNER (em minúsculas). Saída 2 = uso errado; 1 = a imagem
# não veio de nenhum dos dois lugares. Ver docs/desenvolvimento.md (Espelho de imagens).
set -uo pipefail

DONO="${ESPELHO_DONO:-${GITHUB_REPOSITORY_OWNER:-}}"
DONO="$(printf '%s' "$DONO" | tr '[:upper:]' '[:lower:]')"

imagens=()
if [ "${1:-}" = "--lista" ]; then
  [ -n "${2:-}" ] && [ -f "$2" ] || { echo "uso: $0 --lista <arquivo existente>" >&2; exit 2; }
  while IFS= read -r linha || [ -n "$linha" ]; do
    linha="${linha%%#*}"
    linha="$(printf '%s' "$linha" | tr -d '[:space:]')"
    [ -n "$linha" ] && imagens+=("$linha")
  done < "$2"
else
  imagens=("$@")
fi
[ "${#imagens[@]}" -gt 0 ] || { echo "uso: $0 <imagem>... | --lista <arquivo>" >&2; exit 2; }

erros=0
for original in "${imagens[@]}"; do
  nome_versao="${original##*/}"   # postgis/postgis:17-3.5 -> postgis:17-3.5
  if [ -n "$DONO" ] && docker pull "ghcr.io/$DONO/estrata-espelho/$nome_versao" >/dev/null 2>&1; then
    docker tag "ghcr.io/$DONO/estrata-espelho/$nome_versao" "$original"
    echo "espelho: $original veio do espelho no GitHub"
  elif docker pull "$original" >/dev/null 2>&1; then
    echo "::warning::espelho ausente para $original; usei o serviço original (volta ao original)"
  else
    echo "::error::não consegui baixar $original nem do espelho nem do serviço original"
    erros=$((erros + 1))
  fi
done
[ "$erros" -eq 0 ]
