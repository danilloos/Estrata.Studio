# db/tools/_neon_api.sh — função comum dos scripts producao-*.sh (carregada com `source`, não executada).
# Interno do módulo: só os scripts producao-*.sh usam.
#
# Chama a API do Neon (https://console.neon.tech/api/v2). A chave NEON_API_KEY vai ao curl por um
# arquivo de configuração lido na entrada padrão (`-K -`): nunca aparece na linha de comando nem em
# arquivo. Corpo da resposta em $NEON_CORPO (arquivo temporário); o código HTTP em $NEON_CODIGO.
#
#   neon_api METODO /caminho [corpo-json]
#
# Referência (documentação oficial, conferida em 2026-12-16): https://neon.com/docs/reference/api-reference
NEON_BASE="${NEON_BASE:-https://console.neon.tech/api/v2}"

neon_api() {
  local metodo=$1 caminho=$2 corpo=${3:-}
  NEON_CORPO=$(mktemp)
  local args=(-sS -K - -X "$metodo" -H 'Content-Type: application/json' -H 'Accept: application/json' --max-time 60 -o "$NEON_CORPO" -w '%{http_code}')
  if [ -n "$corpo" ]; then args+=(-d "$corpo"); fi
  NEON_CODIGO=$(printf 'header = "Authorization: Bearer %s"\n' "$NEON_API_KEY" | curl "${args[@]}" "$NEON_BASE$caminho") || NEON_CODIGO=000
}

# Mostra só o campo `message` do erro da API (texto da API, sem a chave nem a URL).
neon_erro() {
  local msg
  msg=$(jq -r '.message // empty' "$NEON_CORPO" 2>/dev/null | head -c 300 || true)
  echo "::error::$1 (HTTP $NEON_CODIGO)${msg:+: $msg}"
}

neon_exigir_ambiente() {
  local v
  for v in NEON_API_KEY NEON_PROJECT_ID NEON_BRANCH_ID "$@"; do
    if [ -z "${!v:-}" ]; then
      echo "::error::Falta a variável $v (segredo do ambiente 'producao'). Veja docs/mudanca-banco-producao.md."
      return 1
    fi
  done
}
