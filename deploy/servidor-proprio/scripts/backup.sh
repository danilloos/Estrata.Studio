#!/usr/bin/env bash
# Cópia de segurança cifrada da pilha de servidor próprio: banco (pg_dump) e arquivos enviados (volume do
# armazenamento), cada um cifrado com a chave PÚBLICA do age. Nenhum dado fica em claro no disco e o `.env` NÃO entra
# (guarde-o à parte, veja docs/backup.md, seção 1).
#
#   BACKUP_AGE_RECIPIENT=age1... BACKUP_DESTINO=/srv/copias-estrata scripts/backup.sh
#
# Variáveis:
#   BACKUP_AGE_RECIPIENT  obrigatória. Chave pública do age (começa com age1).
#   BACKUP_DESTINO        obrigatória. Pasta das cópias, FORA do clone do repositório.
#   BACKUP_DIAS           opcional. Cópias com mais de N dias são apagadas (padrão 7).
#   PROJETO               opcional. Nome do projeto do compose; se faltar, lê do .env, e se não houver, `estrata`.
#
# O aplicativo e o armazenamento ficam parados durante a cópia (de dezenas de segundos a poucos minutos) para o banco
# e os arquivos saírem coerentes. Eles voltam sozinhos ao fim, mesmo se a cópia falhar.
# Saída: banco-AAAAMMDD-HHMM.dump.age e arquivos-AAAAMMDD-HHMM.tgz.age, com modo 600 e dono de quem rodou o script.
set -euo pipefail
umask 077

cd "$(dirname "$0")/.."

[ -n "${BACKUP_AGE_RECIPIENT:-}" ] || { echo "backup: defina BACKUP_AGE_RECIPIENT (chave pública do age, age1...)" >&2; exit 2; }
[ -n "${BACKUP_DESTINO:-}" ] || { echo "backup: defina BACKUP_DESTINO (pasta das cópias, fora do clone)" >&2; exit 2; }
command -v age >/dev/null || { echo "backup: age não encontrado" >&2; exit 1; }
case "${BACKUP_DIAS:-7}" in '' | *[!0-9]*) echo "backup: BACKUP_DIAS deve ser um número" >&2; exit 2 ;; esac

destino="$BACKUP_DESTINO"
dias="${BACKUP_DIAS:-7}"
projeto="${PROJETO:-}"
if [ -z "$projeto" ] && [ -f .env ]; then
  projeto=$(sed -n 's/^PROJETO=//p' .env | head -1)
fi
projeto="${projeto:-estrata}"
volume="${projeto}_arquivos"

mkdir -p "$destino"
carimbo=$(date +%Y%m%d-%H%M)

religar() {
  docker compose start arquivos app >/dev/null 2>&1 || true
}
trap religar EXIT

docker compose stop app

# Banco: formato personalizado do pg_dump, direto para o age (sem arquivo em claro).
docker compose exec -T db sh -c 'pg_dump -U postgres -Fc -d "$POSTGRES_DB"' |
  age -r "$BACKUP_AGE_RECIPIENT" -o "$destino/banco-$carimbo.dump.age"

# Arquivos: volume do armazenamento, com o serviço parado.
docker compose stop arquivos
docker run --rm -v "$volume":/data:ro alpine tar czf - -C /data . |
  age -r "$BACKUP_AGE_RECIPIENT" -o "$destino/arquivos-$carimbo.tgz.age"

chmod 600 "$destino/banco-$carimbo.dump.age" "$destino/arquivos-$carimbo.tgz.age"
[ -s "$destino/banco-$carimbo.dump.age" ] && [ -s "$destino/arquivos-$carimbo.tgz.age" ] ||
  { echo "backup: cópia vazia" >&2; exit 1; }

# Retenção: só os nomes que este script cria.
find "$destino" -maxdepth 1 -type f \( -name 'banco-*.dump.age' -o -name 'arquivos-*.tgz.age' \) -mtime +"$dias" -delete

echo "backup: ok $carimbo em $destino"
