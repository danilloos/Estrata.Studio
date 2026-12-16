#!/usr/bin/env bash
# db/tools/producao-ponto-restauracao.sh — cria o ponto de restauração antes de mudar o banco de produção:
# um ramo do Neon, sem computação, copiado do ramo de produção.
#
#   db/tools/producao-ponto-restauracao.sh <primeira-versao-pendente>     (ex.: 0199)
#
# Ambiente: NEON_API_KEY, NEON_PROJECT_ID, NEON_BRANCH_ID (ramo de produção, o pai).
# Opcional: PONTO_DATA (AAAAMMDD; só para teste), GITHUB_OUTPUT (recebe `ponto=<nome>`).
#
# Nome do ramo: antes-<versão>-<data UTC>. Se já existir um ramo com esse nome, ABORTA e não cria nada.
# Depois de criar, lista os ramos de novo e confere que o nome está lá e que a criação não trouxe computação.
#
# API (documentação oficial, https://neon.com/docs/reference/api/branches/create-project-branch):
#   GET  /projects/{project_id}/branches          -> {"branches":[{"id","name",...}]}
#   POST /projects/{project_id}/branches          corpo {"branch":{"name","parent_id"},"endpoints":[]}
#        -> 201 {"branch":{"id","name",...},"endpoints":[...],...}; sem `endpoints` não há computação.
# NÃO CONFERIDO NA DOCUMENTAÇÃO: se a listagem pagina (e a partir de quantos ramos). Hoje a conferência
# de "já existe" olha só a primeira página.
set -euo pipefail
cd "$(dirname "$0")/../.."
# shellcheck source=db/tools/_neon_api.sh
source db/tools/_neon_api.sh

VERSAO="${1:-}"
if ! [[ "$VERSAO" =~ ^[0-9]{4}$ ]]; then
  echo "::error::Versão inválida: informe 4 dígitos (ex.: 0199)."
  exit 2
fi
neon_exigir_ambiente

NOME="antes-${VERSAO}-${PONTO_DATA:-$(date -u +%Y%m%d)}"
CAMINHO="/projects/${NEON_PROJECT_ID}/branches"

listar() {
  neon_api GET "$CAMINHO"
  if [ "${NEON_CODIGO:0:1}" != "2" ]; then
    neon_erro "Não consegui listar os ramos do Neon"
    exit 1
  fi
}

listar
if jq -e --arg n "$NOME" '[.branches[]? | select(.name == $n)] | length > 0' "$NEON_CORPO" >/dev/null; then
  echo "::error::O ponto de restauração $NOME já existe. Nada foi criado nem aplicado. Se a execução anterior parou depois dele, apague esse ramo no painel do Neon ou use outro dia (docs/mudanca-banco-producao.md)."
  exit 1
fi

CORPO=$(jq -nc --arg n "$NOME" --arg p "$NEON_BRANCH_ID" '{branch:{name:$n,parent_id:$p},endpoints:[]}')
neon_api POST "$CAMINHO" "$CORPO"
if [ "${NEON_CODIGO:0:1}" != "2" ]; then
  neon_erro "O Neon recusou a criação do ponto de restauração $NOME"
  exit 1
fi
if [ "$(jq -r '(.endpoints // []) | length' "$NEON_CORPO")" != "0" ]; then
  echo "::error::O ponto de restauração $NOME nasceu com computação. Apague esse ramo no painel do Neon e avise a coordenação."
  exit 1
fi

listar
if ! jq -e --arg n "$NOME" '[.branches[]? | select(.name == $n)] | length > 0' "$NEON_CORPO" >/dev/null; then
  echo "::error::Criei o ponto $NOME, mas ele não aparece na lista de ramos do Neon. Nada foi aplicado."
  exit 1
fi

echo "Ponto de restauração criado: $NOME"
echo "ponto=$NOME" >>"${GITHUB_OUTPUT:-/dev/null}"
