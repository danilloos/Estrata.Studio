#!/usr/bin/env bash
# db/tests/instalacao_primeira_test.sh — teste de integração do comando `npm run instalacao:criar`
# (app/scripts/criar-instalacao.ts) contra bancos REAIS e descartáveis (prefixo est_o5_).
#
# Roda no HOST, de qualquer pasta, e usa o Docker para o Postgres, o migrate.sh e o Node:
#
#   db/tests/instalacao_primeira_test.sh
#
# Variáveis (os padrões abaixo são os nomes do ambiente de desenvolvimento do mantenedor; troque pelos seus):
# PG_CONTAINER=pavicycle_pg, REDE=pavicycle_default, WEB_IMAGE=pavicycle-web, NM_VOLUME=pavicycle_menu_nm,
# PG_SENHA=testpw.
#
# Fica FORA da suíte de acesso (rls_isolation_test.sql) e do vitest: precisa de Docker, migra um banco
# inteiro (dezenas de segundos) e usa um stand-in do serviço de login (db/tests/fixtures/neon_auth_standin.sql).
# Roda quando se mexe em app/lib/instalacao/, em app/lib/neon/usuarios.ts ou no esquema de tenant/app_user.
# Só cria e apaga bancos est_o5_*. Código de saída 0 = todos os cenários passaram.
set -uo pipefail

cd "$(dirname "$0")/../.."
REPO=$(pwd)
PG="${PG_CONTAINER:-pavicycle_pg}"
REDE="${REDE:-pavicycle_default}"
WEB="${WEB_IMAGE:-pavicycle-web}"
NM="${NM_VOLUME:-pavicycle_menu_nm}"
SENHA="${PG_SENHA:-testpw}"
PFX=est_o5_
FALHAS=0

psql_db() { docker exec -i "$PG" psql -U postgres -X -q -v ON_ERROR_STOP=1 "$@"; }
q() { # $1 = banco, $2 = SQL; devolve o valor cru
  docker exec -i "$PG" psql -U postgres -X -tA -d "$1" -c "$2"
}
apagar_bancos() {
  local b
  for b in $(docker exec "$PG" psql -U postgres -X -tA -c "select datname from pg_database where datname like 'est\_o5\_%'"); do
    docker exec "$PG" psql -U postgres -X -q -c "drop database if exists $b" >/dev/null 2>&1
  done
}
trap apagar_bancos EXIT

ok() { echo "  ok   - $1"; }
falha() { echo "  FALHA - $1"; FALHAS=$((FALHAS + 1)); }
espera() { # $1 = descrição, $2 = obtido, $3 = esperado
  if [ "$2" = "$3" ]; then ok "$1"; else falha "$1 (esperado '$3', obtido '$2')"; fi
}
contem() { # $1 = descrição, $2 = texto, $3 = trecho
  if printf '%s' "$2" | grep -qF -- "$3"; then ok "$1"; else falha "$1 (faltou '$3' em: $2)"; fi
}
nao_contem() {
  if printf '%s' "$2" | grep -qF -- "$3"; then falha "$1 (apareceu '$3')"; else ok "$1"; fi
}

# O comando, numa imagem com as dependências de desenvolvimento (a imagem de produção não traz o código-fonte).
SAIDA=""
RC=0
cli() { # $1 = banco, demais = argumentos do comando
  local banco="$1"; shift
  SAIDA=$(docker run --rm --network "$REDE" --user 1000:1000 -e HOME=/tmp \
    -v "$REPO":/repo -v "$NM":/repo/app/node_modules:ro -w /repo/app "$WEB" \
    env -i PATH="/usr/local/bin:/usr/bin:/bin" HOME=/tmp \
      DATABASE_URL_ADMIN="postgresql://postgres:${SENHA}@pg:5432/${banco}" \
      NEXT_PUBLIC_APP_URL="https://app.exemplo.com.br" \
      npx vite-node -c vitest.config.ts scripts/criar-instalacao.ts -- "$@" 2>&1)
  RC=$?
}

EMPRESA="Concessionária Exemplo"
SLUG="concessionaria-exemplo"
CONC="Concessão Exemplo"
NOME="Ana Exemplo"
EMAIL="ana@exemplo.com.br"
ARGS=(--empresa "$EMPRESA" --slug "$SLUG" --concessao "$CONC" --admin-nome "$NOME" --admin-email "$EMAIL")

resumo() { # $1 = banco: contagens que provam "nada mudou"
  q "$1" "select (select count(*) from public.tenant)||'/'||(select count(*) from public.projeto)||'/'||(select count(*) from neon_auth.\"user\")||'/'||(select count(*) from public.app_user)||'/'||(select count(*) from public.projeto_membership)||'/'||(select count(*) from public.platform_admin)||'/'||(select count(*) from public.auditoria)||'/'||(select coalesce(string_agg(id::text, ','), '') from neon_auth.verification)"
}

echo "Preparando bancos descartáveis (${PFX}*)..."
apagar_bancos
psql_db -c "create database ${PFX}base" -c "create database ${PFX}semlogin" -c "create database ${PFX}vazio" || exit 2
for b in base semlogin; do
  docker run --rm --network "$REDE" -v "$REPO":/repo:ro -w /repo postgis/postgis:17-3.5 \
    db/tools/migrate.sh "postgresql://postgres:${SENHA}@pg:5432/${PFX}${b}" >/dev/null || { echo "migrate.sh falhou em ${PFX}${b}"; exit 2; }
done
psql_db -d "${PFX}base" -f /dev/stdin < db/tests/fixtures/neon_auth_standin.sql || exit 2
psql_db -c "create database ${PFX}a template ${PFX}base" -c "create database ${PFX}b template ${PFX}base" || exit 2

echo "1. Pré-condições com mensagem clara"
cli "${PFX}vazio" "${ARGS[@]}"
espera "banco sem esquema: saída diferente de zero" "$RC" "1"
contem "  aponta o migrate.sh" "$SAIDA" "db/tools/migrate.sh"
cli "${PFX}semlogin" "${ARGS[@]}"
espera "banco sem as tabelas do login: saída diferente de zero" "$RC" "1"
contem "  manda subir o serviço de login" "$SAIDA" "suba o serviço de login"
espera "  nada foi criado (login)" "$(q ${PFX}semlogin 'select count(*) from public.tenant')" "0"
cli "${PFX}a" --empresa x
espera "argumentos faltando: saída 2" "$RC" "2"
contem "  lista o que falta" "$SAIDA" "--admin-email é obrigatório"

echo "2. --dry-run em banco novo não grava nada"
ANTES=$(resumo "${PFX}b")
cli "${PFX}b" "${ARGS[@]}" --dry-run
espera "dry-run: saída 0" "$RC" "0"
contem "  diz que nada foi gravado" "$SAIDA" "nada foi gravado"
nao_contem "  não imprime link" "$SAIDA" "/convite?token="
espera "  contagens iguais antes e depois" "$(resumo ${PFX}b)" "$ANTES"
espera "  zero empresas" "$(q ${PFX}b 'select count(*) from public.tenant')" "0"

echo "3. Criação"
cli "${PFX}a" "${ARGS[@]}"
espera "criação: saída 0" "$RC" "0"
LINK=$(printf '%s\n' "$SAIDA" | grep -o 'https://app.exemplo.com.br/convite?token=[^ ]*' | head -1)
contem "  imprime o link de senha no endereço da instalação" "$LINK" "https://app.exemplo.com.br/convite?token="
espera "  uma empresa com o slug" "$(q ${PFX}a "select count(*) from public.tenant where slug='$SLUG' and nome='$EMPRESA' and status='ativo'")" "1"
espera "  uma concessão na empresa" "$(q ${PFX}a "select count(*) from public.projeto p join public.tenant t on t.id=p.tenant_id where t.slug='$SLUG' and p.nome='$CONC'")" "1"
espera "  um usuário de login (sem senha, não banido)" "$(q ${PFX}a "select count(*) from neon_auth.\"user\" where email='$EMAIL' and role='user' and banned=false and \"emailVerified\"=false")" "1"
espera "  nenhuma credencial gravada" "$(q ${PFX}a 'select count(*) from neon_auth.account')" "0"
espera "  usuário do app administrador, mesmo id do login" "$(q ${PFX}a "select count(*) from public.app_user a join neon_auth.\"user\" u on u.id=a.id where u.email='$EMAIL' and a.is_tenant_admin and a.tenant_id=(select id from public.tenant where slug='$SLUG')")" "1"
espera "  vínculo de administrador na concessão" "$(q ${PFX}a "select count(*) from public.projeto_membership m join neon_auth.\"user\" u on u.id=m.user_id where u.email='$EMAIL' and m.role='admin'")" "1"
espera "  administrador da plataforma" "$(q ${PFX}a "select count(*) from public.platform_admin pa join neon_auth.\"user\" u on u.id=pa.id where u.email='$EMAIL'")" "1"
TOKEN="${LINK#*token=}"
espera "  o token do link é o gravado (uma linha, vale ~24 h)" "$(q ${PFX}a "select count(*) from neon_auth.verification where identifier='reset-password:$TOKEN' and \"expiresAt\" > now()+interval '23 hours' and \"expiresAt\" < now()+interval '25 hours' and value=(select id::text from neon_auth.\"user\" where email='$EMAIL')")" "1"
espera "  auditoria da empresa sem autor (conexão do dono)" "$(q ${PFX}a "select count(*) from public.auditoria where entidade_tipo='tenant' and acao='INSERT' and user_id is null")" "1"
nao_contem "  a saída não repete o token fora do link" "$(printf '%s' "$SAIDA" | sed "s#$LINK##g")" "$TOKEN"

echo "4. Idempotência"
ANTES=$(resumo "${PFX}a")
cli "${PFX}a" "${ARGS[@]}"
espera "repetição: saída 0" "$RC" "0"
contem "  diz que não havia nada a fazer" "$SAIDA" "Nada a fazer"
nao_contem "  não emite link novo" "$SAIDA" "/convite?token="
espera "  contagens e token inalterados" "$(resumo ${PFX}a)" "$ANTES"
cli "${PFX}a" "${ARGS[@]}" --novo-link
espera "--novo-link: saída 0" "$RC" "0"
contem "  emite outro link" "$SAIDA" "/convite?token="
espera "  continua uma só linha de verificação" "$(q ${PFX}a 'select count(*) from neon_auth.verification')" "1"
espera "  demais contagens iguais" "$(resumo ${PFX}a | cut -d/ -f1-7)" "$(printf '%s' "$ANTES" | cut -d/ -f1-7)"

echo "5. Outra empresa com administrador da plataforma existente"
OUTRA=(--empresa "Outra Concessionária Exemplo" --slug outra-exemplo --concessao "Outra Concessão" --admin-nome "Bruno Exemplo" --admin-email bruno@exemplo.com.br)
ANTES=$(resumo "${PFX}a")
cli "${PFX}a" "${OUTRA[@]}"
espera "sem --forcar: recusa (saída 1)" "$RC" "1"
contem "  manda usar --forcar" "$SAIDA" "--forcar"
espera "  nada mudou" "$(resumo ${PFX}a)" "$ANTES"
cli "${PFX}a" --empresa "Outro Nome" --slug "$SLUG" --concessao "$CONC" --admin-nome "$NOME" --admin-email "$EMAIL" --forcar
espera "slug de outra empresa: recusa mesmo com --forcar" "$RC" "1"
contem "  cita a empresa dona do slug" "$SAIDA" "$EMPRESA"
cli "${PFX}a" "${OUTRA[@]}" --forcar
espera "com --forcar: cria (saída 0)" "$RC" "0"
espera "  duas empresas" "$(q ${PFX}a 'select count(*) from public.tenant')" "2"
contem "  diz que o usuário administra só a empresa" "$SAIDA" "Esta instalação já tem administrador da plataforma. O usuário criado administra só a empresa Outra Concessionária Exemplo."
espera "  P-12: continua UM só administrador da plataforma" "$(q ${PFX}a 'select count(*) from public.platform_admin')" "1"
espera "  P-12: o administrador da empresa nova NÃO é da plataforma" "$(q ${PFX}a "select count(*) from public.platform_admin pa join neon_auth.\"user\" u on u.id=pa.id where u.email='bruno@exemplo.com.br'")" "0"
espera "  mas é administrador da empresa nova" "$(q ${PFX}a "select count(*) from public.app_user a join public.tenant t on t.id=a.tenant_id where a.email='bruno@exemplo.com.br' and a.is_tenant_admin and t.slug='outra-exemplo'")" "1"
ANTES=$(resumo "${PFX}a")
cli "${PFX}a" "${OUTRA[@]}" --forcar
espera "  repetir a 2ª empresa: saída 0, nada mudou nem concede depois" "$RC$(resumo ${PFX}a)" "0$ANTES"
q "${PFX}a" "update neon_auth.\"user\" set banned=true where email='$EMAIL'" >/dev/null
cli "${PFX}a" --empresa "Empresa Sem Admin Ativo" --slug sem-admin-ativo --concessao "Concessão Três" --admin-nome "Carla Exemplo" --admin-email carla@exemplo.com.br
espera "  único administrador da plataforma bloqueado: nova empresa passa sem --forcar (saída 0)" "$RC" "0"
espera "  e a Carla vira administradora da plataforma (instalação ficou sem ninguém ativo)" "$(q ${PFX}a "select count(*) from public.platform_admin pa join neon_auth.\"user\" u on u.id=pa.id where u.email='carla@exemplo.com.br'")" "1"
q "${PFX}a" "update neon_auth.\"user\" set banned=false where email='$EMAIL'; delete from public.platform_admin where id=(select id from neon_auth.\"user\" where email='carla@exemplo.com.br')" >/dev/null
cli "${PFX}a" --empresa "Terceira" --slug terceira-exemplo --concessao "Terceira" --admin-nome "Ana Exemplo" --admin-email "$EMAIL" --forcar
espera "e-mail já usado em outra empresa: recusa" "$RC" "1"
contem "  explica" "$SAIDA" "outra empresa"

echo "6. O resultado é usável pelas regras do produto (RLS, claims de JWT simulados)"
UID_ADMIN=$(q "${PFX}a" "select id from neon_auth.\"user\" where email='$EMAIL'")
if USO=$(psql_db -d "${PFX}a" -v uid="$UID_ADMIN" -v slug="$SLUG" -v concessao="$CONC" -f /dev/stdin < db/tests/instalacao_usavel_test.sql 2>&1); then
  ok "administrador: is_platform_admin, is_tenant_admin e leitura da própria empresa e concessão"
else
  falha "teste de uso por RLS: $USO"
fi

echo
if [ "$FALHAS" -eq 0 ]; then echo "Todos os cenários passaram."; else echo "$FALHAS falha(s)."; fi
exit $((FALHAS > 0 ? 1 : 0))
