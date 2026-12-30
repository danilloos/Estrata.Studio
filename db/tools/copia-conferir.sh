#!/usr/bin/env bash
# db/tools/copia-conferir.sh — restaura uma cópia do banco (formato custom do pg_dump) num banco
# DESCARTÁVEL e confere o mínimo que prova que a cópia serve.
#
#   db/tools/copia-conferir.sh <arquivo.dump> <postgresql://usuario:senha@host:porta>
#
# O segundo argumento é um servidor DESCARTÁVEL (sem nome de banco), nunca o de produção: o script
# cria um banco temporário `copia_conferencia_<pid>` nele e o apaga ao fim. Precisa de psql e
# pg_restore 17 e de um servidor com PostGIS.
#
# O que confere (qualquer falha = código de saída diferente de 0):
#   1. o arquivo abre (`pg_restore --list`);
#   2. a restauração termina sem nenhum erro (papéis que o dump cita e o servidor não tem são
#      criados sem login e a restauração roda de novo; COPIA_ERROS_ACEITOS pode listar, em regex,
#      erros esperados e conhecidos);
#   3. o registro `supabase_migrations.schema_migrations` existe e tem pelo menos
#      COPIA_MIGRATIONS_MINIMAS versões (padrão 1);
#   4. cada tabela de COPIA_TABELAS_CHAVE (padrão: public.tenant public.app_user public.auditoria)
#      existe e tem pelo menos uma linha.
#
# Nunca imprime o conteúdo das tabelas: só nomes de tabela, a última versão de migration e "tem dados".
set -uo pipefail

if [ $# -ne 2 ]; then
  echo "uso: db/tools/copia-conferir.sh <arquivo.dump> <postgresql://usuario:senha@host:porta>" >&2
  exit 2
fi
DUMP="$1"
SERVIDOR="${2%/}"
TABELAS="${COPIA_TABELAS_CHAVE:-public.tenant public.app_user public.auditoria}"
MINIMAS="${COPIA_MIGRATIONS_MINIMAS:-1}"
ACEITOS="${COPIA_ERROS_ACEITOS:-}"
BANCO="copia_conferencia_$$"
TMP=$(mktemp -d)

limpar() {
  psql "$SERVIDOR/postgres" -X -q -c "drop database if exists $BANCO with (force)" >/dev/null 2>&1
  rm -rf "$TMP"
}
trap limpar EXIT

reprovar() {
  echo "copia-conferir: REPROVADA: $*" >&2
  exit 1
}

[ -f "$DUMP" ] || reprovar "arquivo não encontrado: $DUMP"
case "$MINIMAS" in '' | *[!0-9]*) reprovar "COPIA_MIGRATIONS_MINIMAS deve ser um número" ;; esac

# 1. O arquivo abre?
pg_restore --list "$DUMP" >"$TMP/lista.txt" 2>"$TMP/lista.err" || reprovar "o arquivo não abre como cópia do pg_dump ($(head -1 "$TMP/lista.err"))"
[ -s "$TMP/lista.txt" ] || reprovar "a cópia está vazia"

novo_banco() {
  psql "$SERVIDOR/postgres" -X -q -v ON_ERROR_STOP=1 -c "drop database if exists $BANCO with (force)" -c "create database $BANCO template template0" >/dev/null \
    || reprovar "não consegui criar o banco temporário no servidor descartável"
}

restaurar() {
  pg_restore --no-owner -d "$SERVIDOR/$BANCO" "$DUMP" 2>"$TMP/restore.err"
  grep '^pg_restore: error' "$TMP/restore.err" >"$TMP/erros.txt" || true
}

# 2. Restaura (duas passadas: a segunda só se faltarem papéis).
novo_banco
restaurar
PAPEIS=$(grep -oE 'role "[A-Za-z0-9_]+" does not exist' "$TMP/erros.txt" | sed -E 's/role "([^"]+)".*/\1/' | sort -u)
if [ -n "$PAPEIS" ]; then
  for p in $PAPEIS; do
    psql "$SERVIDOR/postgres" -X -q -c "create role \"$p\" nologin" >/dev/null 2>&1 || true
  done
  echo "copia-conferir: criei $(echo "$PAPEIS" | wc -w) papel(éis) que a cópia cita e o servidor descartável não tinha; restaurando de novo."
  novo_banco
  restaurar
fi
if [ -n "$ACEITOS" ]; then
  grep -vE -- "$ACEITOS" "$TMP/erros.txt" >"$TMP/erros2.txt" || true
  mv "$TMP/erros2.txt" "$TMP/erros.txt"
fi
if [ -s "$TMP/erros.txt" ]; then
  echo "copia-conferir: erros na restauração (primeiros 10):" >&2
  head -10 "$TMP/erros.txt" >&2
  reprovar "a restauração teve $(wc -l <"$TMP/erros.txt") erro(s)"
fi
echo "copia-conferir: restauração sem erros."

# 3. Registro de migrations.
TEM=$(psql "$SERVIDOR/$BANCO" -X -tA -c "select (to_regclass('supabase_migrations.schema_migrations') is not null)::int" 2>/dev/null || echo 0)
[ "$TEM" = "1" ] || reprovar "a cópia não tem o registro supabase_migrations.schema_migrations"
QTD=$(psql "$SERVIDOR/$BANCO" -X -tA -c "select count(*) from supabase_migrations.schema_migrations") || reprovar "não consegui ler o registro de migrations"
ULTIMA=$(psql "$SERVIDOR/$BANCO" -X -tA -c "select coalesce(max(version), '-') from supabase_migrations.schema_migrations")
if [ "$QTD" -lt "$MINIMAS" ]; then
  reprovar "o registro de migrations tem menos versões do que o mínimo ($QTD < $MINIMAS)"
fi
echo "copia-conferir: migrations registradas conferem (última: $ULTIMA)."

# 4. Tabelas-chave com dados.
for t in $TABELAS; do
  case "$t" in
    *.*) ;;
    *) reprovar "tabela-chave '$t' deve vir como esquema.tabela" ;;
  esac
  esq=${t%%.*}
  tab=${t#*.}
  [[ "$esq" =~ ^[a-z_][a-z0-9_]*$ && "$tab" =~ ^[a-z_][a-z0-9_]*$ ]] || reprovar "nome de tabela-chave inválido: $t"
  TEM_DADOS=$(psql "$SERVIDOR/$BANCO" -X -tA -c "select exists (select 1 from \"$esq\".\"$tab\")::int" 2>/dev/null) \
    || reprovar "a tabela-chave $t não existe na cópia restaurada"
  [ "$TEM_DADOS" = "1" ] || reprovar "a tabela-chave $t está vazia na cópia restaurada"
  echo "copia-conferir: $t tem dados."
done

echo "copia-conferir: APROVADA."
