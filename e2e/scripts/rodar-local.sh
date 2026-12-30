#!/usr/bin/env bash
# Roda o roteiro de tela no servidor local, dentro da imagem oficial do Playwright (mesma versão do pacote), na rede
# do próprio servidor (127.0.0.1). Uso (a partir de e2e/):  scripts/rodar-local.sh [argumentos do playwright test]
# Variáveis opcionais: E2E_LINK_ADMIN (link impresso por `npm run instalacao:criar`), E2E_URL, E2E_CORREIO, E2E_PROJETO.
set -euo pipefail
cd "$(dirname "$0")/.."

VERSAO="$(node -p "require('./package.json').devDependencies['@playwright/test']")"
[ -d node_modules ] || npm ci
# Sem E2E_LINK_ADMIN, usa o link gravado por pilha.sh (se existir). Conta já ativa não precisa dele.
if [ -z "${E2E_LINK_ADMIN:-}" ] && [ -s .estado/link-admin.txt ]; then E2E_LINK_ADMIN="$(cat .estado/link-admin.txt)"; fi

# E2E_CPUS="0,1" prende o navegador a esses núcleos (com `docker update --cpuset-cpus` nos contêineres da pilha, imita o
# runner de 2 núcleos do GitHub).
# E2E_MEMORIA (padrão 4g) é o teto de memória do contêiner, sem swap extra: o servidor também hospeda produção.
exec docker run --rm --network host --ipc=host ${E2E_CPUS:+--cpuset-cpus "$E2E_CPUS"} \
  --memory "${E2E_MEMORIA:-4g}" --memory-swap "${E2E_MEMORIA:-4g}" \
  -u "$(id -u):$(id -g)" -e HOME=/tmp \
  -e CI=1 \
  -e DEBUG="${DEBUG:-}" \
  -e E2E_LINK_ADMIN="${E2E_LINK_ADMIN:-}" \
  -e E2E_URL="${E2E_URL:-https://localhost:4501}" \
  -e E2E_CORREIO="${E2E_CORREIO:-http://127.0.0.1:4503}" \
  -e E2E_PROJETO="${E2E_PROJETO:-estrata_e2e}" \
  --group-add "$(stat -c %g /var/run/docker.sock)" \
  -v "$PWD":/work -v /var/run/docker.sock:/var/run/docker.sock -v "$(command -v docker)":/usr/local/bin/docker:ro \
  -w /work "mcr.microsoft.com/playwright:v${VERSAO}-jammy" \
  npx playwright test "$@"
