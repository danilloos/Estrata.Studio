#!/usr/bin/env bash
# db/tools/copia-retencao.sh — retenção das cópias diárias no armazenamento privado.
#
#   db/tools/copia-retencao.sh --vencidos <dias> <AAAAMMDD>     # chaves (stdin) que passaram do prazo
#   db/tools/copia-retencao.sh --apagar <dias>                  # lista o armazenamento e apaga os vencidos
#
# Só considera chaves (caminhos completos no bucket) deste formato, e nenhuma outra:
#   estrata/db-backups/[subpastas/]estrata-copia-AAAAMMDD-HHMMSS.dump.age
# O prefixo `estrata/db-backups/` é FIXO (não vem de variável): o que está fora dele, inclusive a
# pasta da cópia antiga (`db-backups/`), nunca é listado como vencido nem conta entre as 3 mais
# recentes, mesmo que apareça na lista. A data vem do nome do arquivo.
# Vence a cópia com MAIS de <dias> dias (15 dias exatos ainda ficam). As 3 mais recentes nunca são
# apagadas, mesmo vencidas: se o envio parar, o armazenamento não fica zerado.
#
# `--apagar` usa o aws cli e as variáveis COPIA_S3_ENDPOINT, COPIA_S3_BUCKET e as credenciais
# AWS_ACCESS_KEY_ID / AWS_SECRET_ACCESS_KEY. Só lista e apaga dentro do prefixo próprio.
# Precisa que a chave do armazenamento tenha permissão de apagar. Sem essa permissão, use a regra
# de expiração do próprio armazenamento (docs/backup.md) e não rode este passo.
set -euo pipefail

MIN_FICAM=3
PREFIXO="estrata/db-backups/"

data_para_dias() { # AAAAMMDD -> dias desde 1970-01-01
  echo $(($(date -u -d "${1:0:4}-${1:4:2}-${1:6:2}" +%s) / 86400))
}

vencidos() { # $1 = dias, $2 = AAAAMMDD de hoje; chaves em stdin
  local dias="$1" hoje="$2" hoje_d chave nome d validos i=0
  [[ "$dias" =~ ^[0-9]+$ ]] || { echo "dias inválido" >&2; exit 2; }
  [[ "$hoje" =~ ^[0-9]{8}$ ]] || { echo "data inválida (use AAAAMMDD)" >&2; exit 2; }
  hoje_d=$(data_para_dias "$hoje")
  # só chaves do prefixo próprio e do padrão de nome; do mais novo para o mais antigo (pela data do nome)
  validos=$(grep -E "^${PREFIXO}([^/]+/)*estrata-copia-[0-9]{8}-[0-9]{6}\.dump\.age$" \
    | awk -F/ '{print $NF, $0}' | sort -r | cut -d' ' -f2- || true)
  while IFS= read -r chave; do
    [ -n "$chave" ] || continue
    i=$((i + 1))
    [ "$i" -gt "$MIN_FICAM" ] || continue
    nome=${chave##*/}
    d=${nome#estrata-copia-}
    d=${d:0:8}
    if [ $((hoje_d - $(data_para_dias "$d"))) -gt "$dias" ]; then
      echo "$chave"
    fi
  done <<<"$validos"
}

case "${1:-}" in
  --vencidos)
    [ $# -eq 3 ] || { echo "uso: --vencidos <dias> <AAAAMMDD>" >&2; exit 2; }
    vencidos "$2" "$3"
    ;;
  --apagar)
    [ $# -eq 2 ] || { echo "uso: --apagar <dias>" >&2; exit 2; }
    : "${COPIA_S3_ENDPOINT:?}" "${COPIA_S3_BUCKET:?}"
    # `ls --recursive` devolve a chave inteira (sem o nome do bucket) na última coluna.
    LISTA=$(aws s3 ls "s3://${COPIA_S3_BUCKET}/${PREFIXO}" --endpoint-url "$COPIA_S3_ENDPOINT" --recursive | awk '{print $NF}')
    VENCIDAS=$(printf '%s\n' "$LISTA" | vencidos "$2" "$(date -u +%Y%m%d)")
    n=0
    while IFS= read -r chave; do
      [ -n "$chave" ] || continue
      aws s3 rm "s3://${COPIA_S3_BUCKET}/${chave}" --endpoint-url "$COPIA_S3_ENDPOINT" --only-show-errors
      n=$((n + 1))
    done <<<"$VENCIDAS"
    echo "copia-retencao: $n cópia(s) com mais de $2 dias apagada(s)."
    ;;
  *)
    echo "uso: copia-retencao.sh --vencidos <dias> <AAAAMMDD> | --apagar <dias>" >&2
    exit 2
    ;;
esac
