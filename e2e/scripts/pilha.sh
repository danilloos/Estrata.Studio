#!/usr/bin/env bash
# Sobe ou derruba a pilha de servidor próprio usada pelo roteiro de tela (projeto Docker `estrata_e2e`, só em 127.0.0.1).
#
#   e2e/scripts/pilha.sh subir      gera o .env (se não existir), sobe a pilha com o correio de teste, espera o aplicativo
#                                   ficar saudável, cria a instalação (empresa + administradora) e grava o link de
#                                   ativação da administradora em e2e/.estado/link-admin.txt
#   e2e/scripts/pilha.sh derrubar   derruba a pilha, apaga os volumes e o .env gerado
#
# Variáveis opcionais: E2E_PROJETO (padrão estrata_e2e), E2E_PORTA (4501), E2E_HTTP_PORTA (4502), E2E_CORREIO_PORTA (4503).
set -euo pipefail

RAIZ="$(cd "$(dirname "$0")/../.." && pwd)"
SERVIDOR="$RAIZ/deploy/servidor-proprio"
PROJETO="${E2E_PROJETO:-estrata_e2e}"
PORTA="${E2E_PORTA:-4501}"
HTTP_PORTA="${E2E_HTTP_PORTA:-4502}"
CORREIO_PORTA="${E2E_CORREIO_PORTA:-4503}"

cd "$SERVIDOR"

case "${1:-}" in
  subir)
    [ -f .env ] || ./scripts/gerar-env.sh --projeto "$PROJETO" --bind 127.0.0.1 --porta "$PORTA" --http-porta "$HTTP_PORTA" --correio-porta "$CORREIO_PORTA"
    docker compose --profile correio up -d --build
    for _ in $(seq 1 90); do
      estado="$(docker inspect -f '{{.State.Health.Status}}' "${PROJETO}_app" 2>/dev/null || echo ausente)"
      [ "$estado" = "healthy" ] && break
      sleep 5
    done
    [ "$estado" = "healthy" ] || { echo "pilha: o aplicativo não ficou saudável em 7 minutos" >&2; docker compose ps >&2; exit 1; }
    mkdir -p "$RAIZ/e2e/.estado"
    docker compose --profile ferramentas run --rm ferramentas \
      npm run instalacao:criar -- --empresa "Construtora Alfa Exemplo" --slug alfa-exemplo \
      --concessao "Concessao Alfa" --admin-nome "Ana Exemplo" --admin-email ana@exemplo.com.br \
      | tee "$RAIZ/e2e/.estado/instalacao.log"
    grep -o 'https://[^ ]*convite?token=[A-Za-z0-9_-]*' "$RAIZ/e2e/.estado/instalacao.log" | head -n 1 > "$RAIZ/e2e/.estado/link-admin.txt"
    [ -s "$RAIZ/e2e/.estado/link-admin.txt" ] || { echo "pilha: não achei o link da administradora na saída da instalação" >&2; exit 1; }
    echo "pilha: pronta em https://localhost:$PORTA (correio em http://127.0.0.1:$CORREIO_PORTA)"
    ;;
  derrubar)
    docker compose --profile correio --profile ferramentas down -v --remove-orphans
    rm -f .env
    ;;
  *)
    echo "uso: $0 subir | derrubar" >&2
    exit 2
    ;;
esac
