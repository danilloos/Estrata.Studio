#!/usr/bin/env bash
# db/tools/producao-recarregar-dados.sh — recarrega o cache do esquema da Data API do Neon, para que
# função, tabela ou coluna nova apareça. O `notify pgrst` do migrate.sh NÃO chega à Data API gerenciada
# (docs/atualizacao.md, seção 3); sem este passo a função nova fica invisível.
#
#   db/tools/producao-recarregar-dados.sh
#
# Ambiente: NEON_API_KEY, NEON_PROJECT_ID, NEON_BRANCH_ID (ramo de produção), NEON_DATABASE (nome do banco).
#
# API: PATCH /projects/{project_id}/branches/{branch_id}/data-api/{database_name}, corpo vazio `{}`.
# O que a documentação oficial confirma (https://neon.com/docs/data-api/get-started e a lista de
# https://neon.com/docs/reference/api-reference): o caminho e o verbo PATCH ("Update Neon Data API"),
# e que o botão "Refresh schema cache" do Console e `neon data-api refresh-schema` fazem esta recarga.
# PONTO INCERTO (não conferido em página de referência do endpoint, que deu 404): se o corpo `{}` basta
# sem outro campo e qual é o corpo da resposta. A resposta é conferida só pelo código HTTP (2xx).
# Se a API recusar, o passo falha e o texto diz para usar o botão do Console ou a CLI.
set -euo pipefail
cd "$(dirname "$0")/../.."
# shellcheck source=db/tools/_neon_api.sh
source db/tools/_neon_api.sh

neon_exigir_ambiente NEON_DATABASE

neon_api PATCH "/projects/${NEON_PROJECT_ID}/branches/${NEON_BRANCH_ID}/data-api/${NEON_DATABASE}" '{}'
if [ "${NEON_CODIGO:0:1}" != "2" ]; then
  neon_erro "O Neon não recarregou o cache da Data API. As migrations já podem estar aplicadas: recarregue pelo Console (Postgres database > Data API > Refresh schema cache)"
  exit 1
fi
echo "Cache da Data API recarregado (HTTP $NEON_CODIGO)."
