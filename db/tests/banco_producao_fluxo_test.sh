#!/usr/bin/env bash
# db/tests/banco_producao_fluxo_test.sh — guarda estática de .github/workflows/banco-producao.yml.
# Não toca em banco nem em rede. Roda de qualquer pasta:
#
#   bash db/tests/banco_producao_fluxo_test.sh
#
# Garante, lendo só o texto do fluxo:
#   - só `workflow_dispatch` (sem pull_request, push, schedule); confirmação obrigatória; modo conferir/aplicar;
#   - ambiente `producao`, permissões mínimas (só `contents: read`), `concurrency` sem cancelar;
#   - roda só no ramo main (primeiro passo);
#   - segredo só por `NOME: ${{ secrets.X }}` em `env:`, sem eco; nenhuma ação de terceiros; sem artefato;
#   - ordem dos passos e que o modo `conferir` nunca chega aos passos que escrevem;
#   - nenhum identificador real (endereço de banco, projeto ou ramo do Neon) em fluxo, scripts e docs.
# Código de saída 0 = todas as regras passaram.
set -uo pipefail

cd "$(dirname "$0")/../.."
F=.github/workflows/banco-producao.yml
DOC=docs/mudanca-banco-producao.md
FALHAS=0

ok() { echo "  ok   - $1"; }
falha() { echo "  FALHA - $1"; FALHAS=$((FALHAS + 1)); }
tem() { if grep -qE -- "$2" "$F"; then ok "$1"; else falha "$1"; fi; }
nao_tem() { if grep -qE -- "$2" "$F"; then falha "$1 ($(grep -nE -- "$2" "$F" | head -3 | tr '\n' ' '))"; else ok "$1"; fi; }

if [ ! -f "$F" ]; then
  echo "FALHA - $F não existe"
  exit 1
fi

# Sem comentários: as regras de conteúdo valem para o que roda, não para o texto explicativo.
SEMCOM=$(sed -E 's/^[[:space:]]*#.*$//' "$F")

# 1. Gatilho: só workflow_dispatch.
gatilhos=$(awk '/^on:/{f=1;next} f&&/^[^[:space:]]/{f=0} f&&/^  [a-z_]+:/{print $1}' "$F" | paste -sd' ' -)
if [ "$gatilhos" = "workflow_dispatch:" ]; then ok "único gatilho: workflow_dispatch"; else falha "gatilhos: [$gatilhos]"; fi
nao_tem "sem pull_request, push, schedule, workflow_run, workflow_call" '^[[:space:]]+(pull_request|pull_request_target|push|schedule|workflow_run|workflow_call|repository_dispatch|issues|issue_comment)[a-z_]*:'
tem "entrada confirmacao obrigatória" '^      confirmacao:'
if awk '/^      confirmacao:/{f=1;next} f&&/^      [a-z]+:/{f=0} f' "$F" | grep -q 'required: true'; then ok "confirmacao é required: true"; else falha "confirmacao precisa de required: true"; fi
if awk '/^      modo:/{f=1;next} f&&/^      [a-z]+:/{f=0} f' "$F" | grep -q 'default: conferir'; then ok "modo tem padrão conferir"; else falha "modo precisa de default: conferir"; fi
tem "modo é escolha (choice)" 'type: choice'
tem "opções conferir e aplicar" '^          - aplicar'

# 2. Ambiente, permissões, concorrência.
tem "ambiente producao" '^    environment: producao[[:space:]]*$'
perm=$(awk '/^permissions:/{f=1;next} f&&/^[^[:space:]]/{f=0} f&&NF{print}' "$F" | sed 's/[[:space:]]*#.*//' | grep -v '^[[:space:]]*$')
if [ "$perm" = "  contents: read" ]; then ok "permissions = só contents: read"; else falha "permissions diferente de contents: read: [$perm]"; fi
nao_tem "nenhum bloco permissions por job" '^    permissions:'
tem "concurrency com grupo próprio" '^  group: banco-producao'
tem "concurrency não cancela execução em andamento" 'cancel-in-progress: false'
tem "tempo limite" 'timeout-minutes:'

# 3. Segredos.
fora=$(printf '%s\n' "$SEMCOM" | grep -n 'secrets\.' | grep -vE '^[0-9]+:[[:space:]]+[A-Z][A-Z0-9_]*: \$\{\{ secrets\.[A-Z][A-Z0-9_]* \}\}[[:space:]]*$' || true)
if [ -z "$fora" ]; then ok "todo uso de secrets.* é 'NOME: \${{ secrets.X }}' em env:"; else falha "uso de secrets.* fora de env: $fora"; fi
vars_env=$(printf '%s\n' "$SEMCOM" | grep -oE '^[[:space:]]+[A-Z][A-Z0-9_]*: \$\{\{ secrets\.' | sed -E 's/^[[:space:]]+//; s/:.*//' | sort -u | paste -sd'|' -)
if [ -n "$vars_env" ]; then
  eco=$(printf '%s\n' "$SEMCOM" | grep -nE '\b(echo|printf|cat|tee)\b.*\$\{?('"$vars_env"')\b' | grep -v 'DATABASE_URL" \]' || true)
  eco=$(printf '%s\n' "$eco" | grep -v '^$' | grep -vE '\-z "\$' || true)
  if [ -z "$eco" ]; then ok "nenhum echo/printf/cat mostra variável de segredo"; else falha "eco de segredo: $eco"; fi
  interp=$(printf '%s\n' "$SEMCOM" | grep -nE '\$\{\{[^}]*(env|secrets)\.('"$vars_env"')' | grep -vE '^[0-9]+:[[:space:]]+[A-Z][A-Z0-9_]*: ' || true)
  if [ -z "$interp" ]; then ok "segredo não é interpolado em comando"; else falha "interpolação em comando: $interp"; fi
fi
if printf '%s\n' "$SEMCOM" | grep -qE '(set -[a-z]*x|xtrace|--verbose|curl)'; then falha "sem set -x, --verbose nem curl direto no fluxo"; else ok "sem set -x, --verbose nem curl direto no fluxo"; fi
nao_tem "sem artefato nem cache (repositório público)" 'upload-artifact|download-artifact|actions/cache'
usos=$(grep -E '^[[:space:]]*-?[[:space:]]*uses:' "$F" | sed -E 's/.*uses:[[:space:]]*//; s/[[:space:]]*#.*//' | sort -u)
terceiros=$(echo "$usos" | grep -vE '^actions/checkout@v[0-9]+$' | grep -v '^$' || true)
if [ -z "$terceiros" ]; then ok "só actions/checkout@vN"; else falha "ação não permitida: $terceiros"; fi

# 4. Ordem dos passos e condição do modo.
passo() { # número da linha do passo cujo `name:` contém $1
  grep -nE "^      - name: .*$1" "$F" | head -1 | cut -d: -f1
}
bloco() { awk -v n="$1" 'NR==n{f=1;print;next} f&&/^      - /{exit} f{print}' "$F"; }
ant=0
ordem_ok=1
for rotulo in "Recusar qualquer ramo" "Conferir a versão digitada" "Cliente psql" "Esconder as partes" "Conferir as migrations pendentes" "Contar a trilha" "Criar o ponto de restauração" "Aplicar as migrations" "Recarregar o cache" "Conferência final" "Resumo"; do
  n=$(passo "$rotulo")
  if [ -z "$n" ]; then falha "passo ausente: $rotulo"; ordem_ok=0; continue; fi
  if [ "$n" -le "$ant" ]; then falha "passo fora de ordem: $rotulo"; ordem_ok=0; fi
  ant=$n
done
[ "$ordem_ok" -eq 1 ] && ok "ordem: ramo, versão, psql, máscara, conferir, contar antes, ponto, aplicar, recarregar, final, resumo"
chk=$(grep -nE '^      - uses: actions/checkout' "$F" | head -1 | cut -d: -f1)
if [ -n "$chk" ] && [ "$chk" -gt "$(passo 'Conferir a versão digitada')" ] && [ "$chk" -lt "$(passo 'Esconder as partes')" ]; then ok "checkout depois das validações de entrada e antes da máscara"; else falha "posição do checkout"; fi
if [ "$(passo 'Recusar qualquer ramo')" = "$(grep -nE '^      - ' "$F" | head -1 | cut -d: -f1)" ]; then ok "o recuso de ramo é o primeiro passo"; else falha "recusa de ramo precisa ser o primeiro passo"; fi
bloco "$(passo 'Recusar qualquer ramo')" | grep -q 'refs/heads/main' && ok "recusa compara com refs/heads/main" || falha "recusa deve comparar com refs/heads/main"

for rotulo in "Contar a trilha" "Criar o ponto de restauração" "Aplicar as migrations" "Recarregar o cache" "Conferência final"; do
  b=$(bloco "$(passo "$rotulo")")
  if printf '%s\n' "$b" | grep -q "inputs.modo == 'aplicar'" && printf '%s\n' "$b" | grep -q "pendentes == 'sim'"; then ok "só roda em modo aplicar com pendente: $rotulo"; else falha "passo sem a condição de modo aplicar e pendente: $rotulo"; fi
done
b=$(bloco "$(passo 'Conferir as migrations pendentes')")
if printf '%s\n' "$b" | grep -q "producao-conferir.sh pendentes" && ! printf '%s\n' "$b" | grep -qE 'NEON_|migrate\.sh'; then ok "conferir (dry-run) só chama producao-conferir.sh pendentes, sem chave do Neon"; else falha "o passo de conferir não pode tocar o Neon nem aplicar"; fi
if printf '%s\n' "$b" | grep -q "inputs.modo"; then falha "o passo de conferir não pode depender do modo (roda nos dois)"; else ok "conferir roda nos dois modos"; fi
b=$(bloco "$(passo 'Aplicar as migrations')")
if printf '%s\n' "$b" | grep -q 'db/tools/migrate.sh' && ! printf '%s\n' "$b" | grep -q -- '--dry-run' && ! printf '%s\n' "$b" | grep -qE 'migrate\.sh[[:space:]]+"?\$'; then ok "aplicar usa migrate.sh real, URL só por DATABASE_URL"; else falha "aplicar: migrate.sh sem --dry-run e sem URL na linha de comando"; fi
# A chave do Neon só entra nos dois passos que chamam a API.
chaves=$(grep -n 'PRODUCAO_NEON_API_KEY' "$F" | wc -l | tr -d ' ')
if [ "$chaves" = "2" ]; then ok "a chave de API do Neon aparece em exatamente 2 passos"; else falha "chave de API em $chaves lugares (esperado 2)"; fi
tem "ponto de restauração usa producao-ponto-restauracao.sh" 'db/tools/producao-ponto-restauracao\.sh'
tem "recarga usa producao-recarregar-dados.sh" 'db/tools/producao-recarregar-dados\.sh'
tem "conferência final usa producao-conferir.sh depois" 'producao-conferir\.sh depois'
tem "resumo no GITHUB_STEP_SUMMARY" 'GITHUB_STEP_SUMMARY'
tem "resumo avisa que NÃO restaura sozinho" 'NÃO restaura sozinho'
tem "resumo lembra de aguardar a implantação" 'Aguarde a implantação e rode a conferência da produção'
b=$(bloco "$(passo 'Resumo')")
if printf '%s\n' "$b" | grep -q "always()"; then ok "resumo roda sempre"; else falha "resumo precisa de always()"; fi

# 5. Nenhum identificador real.
ARQS="$F db/tools/_neon_api.sh db/tools/producao-*.sh $DOC"
# shellcheck disable=SC2086
real=$(grep -nEi '(ep|br|prj)-[a-z]+-[a-z]+-[a-z0-9]{6,}|@[a-z0-9.-]*neon\.tech|postgres(ql)?://[^[:space:]"]+:[^[:space:]"@]+@[a-z0-9.-]+' $ARQS 2>/dev/null | grep -viE 'ficticio|exemplo|SENHA|usuario' || true)
if [ -z "$real" ]; then ok "nenhum endereço de banco nem identificador do Neon nos arquivos do fluxo"; else falha "possível identificador real: $real"; fi

# 6. Ligação na verificação (sem job novo) e documentação.
V=.github/workflows/verificacao.yml
acesso=$(awk '/^  acesso:/{f=1;next} f&&/^  [a-z_]+:[[:space:]]*$/{f=0} f' "$V")
if printf '%s\n' "$acesso" | grep -q 'bash db/tests/producao_scripts_test.sh' && printf '%s\n' "$acesso" | grep -q 'bash db/tests/banco_producao_fluxo_test.sh'; then ok "os dois testes estão no job acesso"; else falha "verificacao.yml: os dois testes devem estar no job acesso"; fi
if [ "$(awk '/^jobs:/{f=1;next} f' "$V" | grep -cE '^  [a-z_-]+:[[:space:]]*$')" = "7" ]; then ok "verificacao.yml continua com exatamente 7 jobs"; else falha "verificacao.yml mudou a quantidade de jobs"; fi
if [ -f "$DOC" ]; then
  for nome in PRODUCAO_BANCO_URL PRODUCAO_NEON_API_KEY PRODUCAO_NEON_PROJECT_ID PRODUCAO_NEON_BRANCH_ID PRODUCAO_NEON_DATABASE; do
    if grep -q "$nome" "$DOC" && grep -q "secrets.$nome" "$F"; then ok "documentado e usado: $nome"; else falha "segredo $nome fora de sincronia entre o fluxo e $DOC"; fi
  done
  usados=$(grep -oE 'secrets\.[A-Z][A-Z0-9_]*' "$F" | sort -u | wc -l | tr -d ' ')
  if [ "$usados" = "5" ]; then ok "o fluxo usa exatamente 5 segredos"; else falha "o fluxo usa $usados segredos (esperado 5)"; fi
  if grep -q 'mudanca-banco-producao.md' docs/atualizacao.md; then ok "docs/atualizacao.md aponta para a página"; else falha "docs/atualizacao.md precisa apontar para $DOC"; fi
else
  falha "$DOC não existe"
fi

echo
if [ "$FALHAS" -eq 0 ]; then echo "banco_producao_fluxo_test: todas as regras passaram."; else echo "banco_producao_fluxo_test: $FALHAS regra(s) falharam."; fi
exit "$FALHAS"
