#!/usr/bin/env bash
# Gera o arquivo .env desta instalação a partir de .env.exemplo: troca cada TROQUE_HEX_<n> por n bytes aleatórios em
# hexadecimal (openssl) e preenche os endereços. Não sobrescreve um .env existente sem --forcar.
#
#   scripts/gerar-env.sh                                  # primeira execução: https://localhost
#   scripts/gerar-env.sh --porta 8443                     # https://localhost:8443 (443 ocupada)
#   scripts/gerar-env.sh --dominio app.empresa.com.br --arquivos arquivos.empresa.com.br
#   scripts/gerar-env.sh --dominio app.exemplo.internal --arquivos arquivos.exemplo.internal --bind 192.0.2.10   (rede local, sem domínio)
#   scripts/gerar-env.sh --projeto o4 --bind 127.0.0.1 --porta 3843 --http-porta 3880 --correio-porta 3821   (ensaio)
set -euo pipefail

cd "$(dirname "$0")/.."

dominio="localhost"
arquivos=""
porta="443"
http_porta="80"
bind=""
projeto=""
correio_porta=""
forcar=0
while [ $# -gt 0 ]; do
  case "$1" in
    --dominio) dominio="$2"; shift 2 ;;
    --arquivos) arquivos="$2"; shift 2 ;;
    --porta) porta="$2"; shift 2 ;;
    --http-porta) http_porta="$2"; shift 2 ;;
    --bind) bind="$2"; shift 2 ;;
    --projeto) projeto="$2"; shift 2 ;;
    --correio-porta) correio_porta="$2"; shift 2 ;;
    --forcar) forcar=1; shift ;;
    *) echo "gerar-env: argumento desconhecido: $1" >&2; exit 2 ;;
  esac
done

[ -f .env.exemplo ] || { echo "gerar-env: .env.exemplo não encontrado" >&2; exit 1; }
if [ -e .env ] && [ "$forcar" -ne 1 ]; then
  echo "gerar-env: .env já existe e não foi tocado. Para gerar de novo (apaga os segredos atuais!) use --forcar." >&2
  exit 1
fi
command -v openssl >/dev/null || { echo "gerar-env: openssl não encontrado" >&2; exit 1; }

if [ -z "$arquivos" ]; then
  case "$dominio" in
    localhost) arquivos="arquivos.localhost" ;;
    *) arquivos="arquivos.$dominio" ;;
  esac
fi
sufixo=""
[ "$porta" = "443" ] || sufixo=":$porta"
ca_extra=""
case "$dominio" in
  # Nomes para os quais o Caddy emite certificado interno: o aplicativo precisa confiar nele para falar com os arquivos.
  localhost | *.localhost | *.internal | *.local) ca_extra="/proxy-ca/root.crt" ;;
esac

umask 077
saida=".env.novo.$$"
trap 'rm -f "$saida"' EXIT
: > "$saida"
while IFS= read -r linha || [ -n "$linha" ]; do
  while [[ "$linha" =~ TROQUE_HEX_([0-9]+) ]]; do
    n="${BASH_REMATCH[1]}"
    linha="${linha/TROQUE_HEX_$n/$(openssl rand -hex "$n")}"
  done
  linha="${linha//@@APP_HOST@@/$dominio}"
  linha="${linha//@@ARQUIVOS_HOST@@/$arquivos}"
  linha="${linha//@@PROXY_PORTA@@/$porta}"
  linha="${linha//@@APP_URL@@/https://$dominio$sufixo}"
  linha="${linha//@@ARQUIVOS_URL@@/https://$arquivos$sufixo}"
  linha="${linha//@@CA_EXTRA@@/$ca_extra}"
  case "$linha" in
    PROJETO=*) [ -z "$projeto" ] || linha="PROJETO=$projeto" ;;
    PROXY_BIND=*) [ -z "$bind" ] || linha="PROXY_BIND=$bind" ;;
    PROXY_HTTP_PORTA=*) linha="PROXY_HTTP_PORTA=$http_porta" ;;
    CORREIO_PORTA=*) [ -z "$correio_porta" ] || linha="CORREIO_PORTA=$correio_porta" ;;
  esac
  printf '%s\n' "$linha" >> "$saida"
done < .env.exemplo

mv "$saida" .env
chmod 600 .env
trap - EXIT
echo "gerar-env: .env criado (permissão 600). Segredos gerados; endereço: https://$dominio$sufixo"
echo "gerar-env: confira a seção 'O que você precisa conferir' (remetente, e-mail, operador dos dados) antes de subir."
