#!/usr/bin/env bash
# db/tests/imagem_espelho_test.sh — testa .github/scripts/imagem-espelho.sh com um dublê de `docker` e confere
# estaticamente os fluxos que usam o espelho de imagens. Não toca em rede nem em Docker de verdade:
#
#   bash db/tests/imagem_espelho_test.sh
#
# Código de saída 0 = tudo certo.
set -uo pipefail

cd "$(dirname "$0")/../.."
RAIZ="$PWD"
S=.github/scripts/imagem-espelho.sh
LISTA=.github/imagens-espelho.txt
ESP=.github/workflows/espelhar-imagens.yml
V=.github/workflows/verificacao.yml
FALHAS=0
ok() { echo "  ok   - $1"; }
falha() { echo "  FALHA - $1"; FALHAS=$((FALHAS + 1)); }

TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
mkdir -p "$TMP/bin"
# Dublê: registra cada chamada em $LOG; `pull` falha se a imagem contém algum trecho de $FALTA (separado por espaço).
cat > "$TMP/bin/docker" <<'DUBLE'
#!/usr/bin/env bash
echo "docker $*" >> "$LOG"
if [ "${1:-}" = "pull" ]; then
  for t in ${FALTA:-}; do
    case "$2" in *"$t"*) echo "Error response: not found" >&2; exit 1 ;; esac
  done
fi
exit 0
DUBLE
chmod +x "$TMP/bin/docker"

rodar() { # rodar <FALTA> <args...>  → grava $TMP/log, $TMP/saida; devolve o código
  local falta="$1"; shift
  : > "$TMP/log"
  LOG="$TMP/log" FALTA="$falta" PATH="$TMP/bin:$PATH" GITHUB_REPOSITORY_OWNER="Dono-Teste" \
    bash "$RAIZ/$S" "$@" > "$TMP/saida" 2>&1
}

if [ ! -f "$S" ]; then
  falha "$S não existe"
else
  ESPELHO="ghcr.io/dono-teste/estrata-espelho"
  # 1. Espelho presente: não toca o original.
  rodar "" postgis/postgis:17-3.5; cod=$?
  if [ "$cod" = 0 ]; then ok "espelho presente: sai com 0"; else falha "espelho presente: código $cod"; fi
  grep -qx "docker pull $ESPELHO/postgis:17-3.5" "$TMP/log" && ok "baixa do espelho (dono em minúsculas, nome sem organização)" || falha "não baixou do espelho: $(cat "$TMP/log")"
  grep -qx "docker tag $ESPELHO/postgis:17-3.5 postgis/postgis:17-3.5" "$TMP/log" && ok "marca com o nome original" || falha "não marcou com o nome original"
  grep -qx "docker pull postgis/postgis:17-3.5" "$TMP/log" && falha "tocou o original com o espelho presente" || ok "não toca o original"

  # 2. Espelho ausente: usa o original e avisa.
  rodar "estrata-espelho" postgrest/postgrest:v16.8; cod=$?
  if [ "$cod" = 0 ]; then ok "espelho ausente: sai com 0"; else falha "espelho ausente: código $cod"; fi
  grep -qx "docker pull postgrest/postgrest:v16.8" "$TMP/log" && ok "volta ao original" || falha "não baixou do original"
  grep -qE 'espelho ausente|volta ao original|original' "$TMP/saida" && grep -q '::warning' "$TMP/saida" && ok "avisa (::warning::)" || falha "não avisou: $(cat "$TMP/saida")"
  grep -q ' tag ' "$TMP/log" && falha "marcou sem necessidade (o original já tem o nome)" || ok "não marca (o original já tem o nome)"

  # 3. Os dois ausentes: erro claro.
  rodar "estrata-espelho postgrest" postgrest/postgrest:v16.8; cod=$?
  if [ "$cod" != 0 ]; then ok "os dois ausentes: erro (código $cod)"; else falha "os dois ausentes: devia falhar"; fi
  grep -q '::error' "$TMP/saida" && ok "mensagem de erro clara" || falha "sem mensagem de erro: $(cat "$TMP/saida")"

  # 4. Nunca faz login; lista de arquivo; sem argumento = erro de uso.
  printf '%s\n' '# comentário' 'caddy:2.11.9-alpine' '' 'node:24-alpine' > "$TMP/lista.txt"
  rodar "" --lista "$TMP/lista.txt"; cod=$?
  if [ "$cod" = 0 ] && grep -qx "docker pull $ESPELHO/caddy:2.11.9-alpine" "$TMP/log" && grep -qx "docker pull $ESPELHO/node:24-alpine" "$TMP/log"; then ok "--lista lê o arquivo (ignora comentário e linha vazia)"; else falha "--lista falhou: $(cat "$TMP/log")"; fi
  if grep -qE 'docker (login|logout)' "$TMP/log"; then falha "o script fez login"; else ok "nunca faz login"; fi
  if grep -nE 'docker[[:space:]]+login|--password' "$S" | grep -v '^[0-9]*:[[:space:]]*#' | grep -q .; then falha "o script menciona login"; else ok "o script não tem login"; fi
  rodar ""; cod=$?
  if [ "$cod" = 2 ]; then ok "sem argumento: erro de uso (2)"; else falha "sem argumento: código $cod"; fi
fi

# 5. Lista única e fluxo de espelhamento.
if [ -f "$LISTA" ]; then
  for im in postgis/postgis:17-3.5 postgrest/postgrest:v16.8 chrislusf/seaweedfs:4.57 caddy:2.11.9-alpine axllent/mailpit:v1.35.0 node:24-alpine; do
    grep -qxF "$im" "$LISTA" && ok "lista tem $im" || falha "lista sem $im"
  done
  # Toda imagem do compose precisa estar na lista (as que não são construídas aqui).
  for im in $(grep -E '^[[:space:]]+image: [a-z]' deploy/servidor-proprio/docker-compose.yml | sed 's/.*image: //'); do
    grep -qxF "$im" "$LISTA" && ok "compose: $im está na lista" || falha "compose usa $im e a lista não tem"
  done
  grep -q 'ghcr.io' "$LISTA" && falha "a lista não pode citar o dono nem o ghcr" || ok "lista sem dono nem registro"
else
  falha "$LISTA não existe"
fi
if [ -f "$ESP" ]; then
  grep -qE '^on:' "$ESP" && grep -q 'workflow_dispatch' "$ESP" && ok "espelhar: gatilho manual" || falha "espelhar sem workflow_dispatch"
  grep -qE 'pull_request|push:' "$ESP" && falha "espelhar não pode rodar em pull request nem push" || ok "espelhar não roda em pull request nem push"
  perm=$(awk '/^permissions:/{f=1;next} f&&/^[^[:space:]]/{f=0} f&&NF{print}' "$ESP" | sed 's/[[:space:]]*#.*//;s/^[[:space:]]*//' | grep -v '^$' | sort | paste -sd'|' -)
  [ "$perm" = "contents: read|packages: write" ] && ok "espelhar: permissões mínimas" || falha "espelhar: permissões [$perm]"
  grep -q 'github.repository_owner' "$ESP" && ok "dono vem de github.repository_owner" || falha "espelhar sem github.repository_owner"
  grep -q 'imagetools create' "$ESP" && ok "copia o manifesto (imagetools create)" || falha "espelhar sem imagetools create"
  grep -q 'imagens-espelho.txt' "$ESP" && ok "lê a lista única" || falha "espelhar não lê a lista"
  grep -qE 'secrets\.' "$ESP" && falha "espelhar usa segredo (só o token padrão serve)" || ok "espelhar sem segredo"
else
  falha "$ESP não existe"
fi

# 6. verificacao.yml: sem serviço de banco do Docker Hub, e usa o script.
if grep -qE '^    services:' "$V"; then falha "verificacao.yml ainda declara services:"; else ok "verificacao.yml sem services: (banco sobe por docker run)"; fi
[ "$(grep -c 'imagem-espelho.sh' "$V")" -ge 2 ] && ok "verificacao.yml usa o script nos dois jobs" || falha "verificacao.yml precisa usar imagem-espelho.sh no acesso e no roteiro"
grep -qE 'docker (login|logout)' "$V" && falha "verificacao.yml faz login" || ok "verificacao.yml sem login"
[ "$(awk '/^jobs:/{f=1;next} f' "$V" | grep -cE '^  [a-z_-]+:[[:space:]]*$')" = "7" ] && ok "continua com 7 jobs" || falha "número de jobs mudou"
for n in 'Tipos e testes' 'Build' 'Suíte de acesso entre clientes' 'Serviço de login' 'Auditoria de dependências'; do
  grep -qE "^    name: $n\$" "$V" && ok "job '$n' mantido" || falha "job '$n' sumiu"
done
# O roteiro de tela roda em três partes: nome, lista de partes e divisão têm de concordar, senão parte dos casos some calada.
grep -qxF '    name: Roteiro de tela (${{ matrix.parte }} de 3)' "$V" && ok "job 'Roteiro de tela' mantido, em 3 partes" || falha "job 'Roteiro de tela' sumiu"
grep -qxF '        parte: [1, 2, 3]' "$V" && ok "roteiro: partes 1, 2 e 3" || falha "roteiro: lista de partes mudou"
grep -qF -- '--shard=${{ matrix.parte }}/3 ' "$V" && ok "roteiro: divisão em 3" || falha "roteiro: divisão não casa com as partes"

echo
if [ "$FALHAS" -eq 0 ]; then echo "imagem_espelho_test: tudo certo."; else echo "imagem_espelho_test: $FALHAS falha(s)."; fi
exit "$FALHAS"
