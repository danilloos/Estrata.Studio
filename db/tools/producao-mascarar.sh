#!/usr/bin/env bash
# db/tools/producao-mascarar.sh — pede ao GitHub para esconder do registro as PARTES do endereço do
# banco (servidor, usuário, nome do banco). O GitHub já esconde o segredo inteiro; as partes soltas
# (por exemplo, o servidor numa mensagem de erro do psql) ele não esconderia.
#
#   DATABASE_URL=... db/tools/producao-mascarar.sh
#
# Imprime só linhas `::add-mask::<parte>`; o GitHub troca o valor por *** no registro. Nunca imprime a senha.
set -euo pipefail

URL="${DATABASE_URL:-}"
[ -n "$URL" ] || exit 0
resto=${URL#*://}
cred=${resto%%@*}
usuario=${cred%%:*}
servidor=${resto#*@}
banco=${servidor#*/}
banco=${banco%%\?*}
servidor=${servidor%%[:/?]*}
for parte in "$servidor" "$usuario" "$banco"; do
  if [ -n "$parte" ] && [ "$parte" != "$URL" ]; then
    echo "::add-mask::$parte"
  fi
done
