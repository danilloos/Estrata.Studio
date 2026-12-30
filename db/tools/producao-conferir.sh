#!/usr/bin/env bash
# db/tools/producao-conferir.sh — conferências do fluxo de mudança de banco na produção. SÓ LEITURA.
#
#   db/tools/producao-conferir.sh pendentes <versao>   roda `migrate.sh --dry-run`; a lista de pendentes
#                                                      tem de terminar na versão digitada
#   db/tools/producao-conferir.sh antes                guarda a contagem da trilha `auditoria`
#   db/tools/producao-conferir.sh depois <versao>      última versão registrada = versão digitada e
#                                                      contagem da trilha igual à de antes
#
# Ambiente: DATABASE_URL (endereço do banco; nunca é impresso). Opcional: MIGRATE_CMD (padrão
# db/tools/migrate.sh; os testes trocam por um dublê), PRODUCAO_ESTADO (arquivo da contagem de antes),
# GITHUB_OUTPUT (recebe pendentes=sim|nao, primeira=NNNN, ultima=NNNN).
# Imprime só versões e números. Todo SQL é `select`.
set -euo pipefail
cd "$(dirname "$0")/../.."

ESTADO="${PRODUCAO_ESTADO:-${RUNNER_TEMP:-/tmp}/producao-auditoria-antes}"
MIGRATE_CMD="${MIGRATE_CMD:-db/tools/migrate.sh}"
SAIDA="${GITHUB_OUTPUT:-/dev/null}"

versao_valida() {
  if ! [[ "${1:-}" =~ ^[0-9]{4}$ ]]; then
    echo "::error::Versão inválida: informe 4 dígitos (ex.: 0199)."
    exit 2
  fi
}
exigir_url() {
  if [ -z "${DATABASE_URL:-}" ]; then
    echo "::error::Falta DATABASE_URL (segredo do ambiente 'producao')."
    exit 2
  fi
}
contar_trilha() {
  local n
  n=$(psql "$DATABASE_URL" -X -tA -v ON_ERROR_STOP=1 -c "select count(*) from public.auditoria")
  n=${n//[[:space:]]/}
  if ! [[ "$n" =~ ^[0-9]+$ ]]; then
    echo "::error::A contagem da trilha de auditoria não veio como número."
    exit 1
  fi
  echo "$n"
}

modo="${1:-}"
case "$modo" in
  pendentes)
    versao_valida "${2:-}"
    VERSAO=$2
    exigir_url
    # O migrate.sh lê a URL de DATABASE_URL (não vai na linha de comando).
    if ! SAIDA_MIGRATE=$("$MIGRATE_CMD" --dry-run 2>&1); then
      printf '%s\n' "$SAIDA_MIGRATE"
      echo "::error::A conferência (dry-run) falhou. Nada foi aplicado."
      exit 1
    fi
    printf '%s\n' "$SAIDA_MIGRATE"
    LISTA=$(printf '%s\n' "$SAIDA_MIGRATE" | sed -nE 's/^→ ([0-9]{4})_.*/\1/p')
    if [ -z "$LISTA" ]; then
      echo "pendentes=nao" >>"$SAIDA"
      echo "::warning::Nenhuma migration pendente. Nada a aplicar; nenhum ponto de restauração foi criado."
      exit 0
    fi
    PRIMEIRA=$(printf '%s\n' "$LISTA" | head -n 1)
    ULTIMA=$(printf '%s\n' "$LISTA" | tail -n 1)
    if [ "$ULTIMA" != "$VERSAO" ]; then
      echo "::error::A última migration pendente é $ULTIMA, mas você digitou $VERSAO. Nada foi aplicado. Confira o código em main e a versão digitada."
      exit 1
    fi
    {
      echo "pendentes=sim"
      echo "primeira=$PRIMEIRA"
      echo "ultima=$ULTIMA"
    } >>"$SAIDA"
    echo "Pendentes: de $PRIMEIRA a $ULTIMA ($(printf '%s\n' "$LISTA" | wc -l | tr -d ' ') migration(s))."
    ;;
  antes)
    exigir_url
    N=$(contar_trilha)
    printf '%s\n' "$N" >"$ESTADO"
    echo "Linhas da trilha de auditoria antes: $N"
    ;;
  depois)
    versao_valida "${2:-}"
    VERSAO=$2
    exigir_url
    if [ ! -s "$ESTADO" ]; then
      echo "::error::Não há contagem de 'antes' gravada. O passo de contagem não rodou."
      exit 1
    fi
    ANTES=$(cat "$ESTADO")
    REGISTRADA=$(psql "$DATABASE_URL" -X -tA -v ON_ERROR_STOP=1 -c "select max(version) from supabase_migrations.schema_migrations")
    REGISTRADA=${REGISTRADA//[[:space:]]/}
    DEPOIS=$(contar_trilha)
    echo "Última versão registrada: $REGISTRADA (esperada: $VERSAO)"
    echo "Linhas da trilha de auditoria: antes $ANTES, depois $DEPOIS"
    ERRO=0
    if [ "$REGISTRADA" != "$VERSAO" ]; then
      echo "::error::A última versão registrada ($REGISTRADA) não é a digitada ($VERSAO)."
      ERRO=1
    fi
    # A trilha só cresce: linha a mais é uso normal do sistema durante a execução (aviso); linha a MENOS é perda (erro).
    if [ "$DEPOIS" -lt "$ANTES" ]; then
      echo "::error::A trilha de auditoria DIMINUIU de $ANTES para $DEPOIS linhas. Linhas da trilha nunca são apagadas: pare e confira."
      ERRO=1
    elif [ "$DEPOIS" -gt "$ANTES" ]; then
      echo "::warning::A trilha de auditoria cresceu de $ANTES para $DEPOIS linhas (uso normal do sistema durante a execução)."
    fi
    exit "$ERRO"
    ;;
  *)
    echo "uso: db/tools/producao-conferir.sh pendentes <versao> | antes | depois <versao>" >&2
    exit 2
    ;;
esac
