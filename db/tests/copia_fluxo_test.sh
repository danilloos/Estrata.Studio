#!/usr/bin/env bash
# db/tests/copia_fluxo_test.sh — guarda estática de .github/workflows/copia-diaria.yml.
# Não toca em banco nem em rede. Roda de qualquer pasta:
#
#   bash db/tests/copia_fluxo_test.sh
#
# Garante, lendo só o texto do fluxo:
#   - o segredo entra só por NOME, em `env:` (`NOME: ${{ secrets.NOME }}`), nunca dentro de `run:`;
#   - nenhum `echo`/`printf`/`set -x` mostra valor de segredo;
#   - permissões mínimas (só `contents: read`);
#   - nenhum artefato de execução (o repositório é público);
#   - gatilho agendado E manual; passo de checagem dos segredos presente e em português;
#   - só a ação `actions/checkout`, com versão fixada; nenhuma ação de terceiros;
#   - nada escreve no banco de produção.
# Código de saída 0 = todas as regras passaram.
set -uo pipefail

cd "$(dirname "$0")/../.."
F=.github/workflows/copia-diaria.yml
FALHAS=0

ok() { echo "  ok   - $1"; }
falha() { echo "  FALHA - $1"; FALHAS=$((FALHAS + 1)); }
tem() { if grep -qE -- "$2" "$F"; then ok "$1"; else falha "$1"; fi; }
nao_tem() { if grep -qE -- "$2" "$F"; then falha "$1 ($(grep -nE -- "$2" "$F" | head -3 | tr '\n' ' '))"; else ok "$1"; fi; }

if [ ! -f "$F" ]; then
  echo "FALHA - $F não existe"
  exit 1
fi

# 1. Segredo só por nome, só em env:.
fora_do_padrao=$(grep -n 'secrets\.' "$F" | grep -vE '^[0-9]+:[[:space:]]+[A-Z][A-Z0-9_]*: \$\{\{ secrets\.[A-Z][A-Z0-9_]* \}\}[[:space:]]*$' | grep -vE '^[0-9]+:[[:space:]]*#' || true)
if [ -z "$fora_do_padrao" ]; then ok "todo uso de secrets.* é 'NOME: \${{ secrets.NOME }}' em env:"; else falha "uso de secrets.* fora de env: $fora_do_padrao"; fi

# 2. Sem eco de segredo.
nomes=$(grep -oE 'secrets\.[A-Z][A-Z0-9_]*' "$F" | sed 's/secrets\.//' | sort -u | paste -sd'|' -)
if [ -z "$nomes" ]; then falha "nenhum segredo declarado"; else ok "segredos declarados: $(echo "$nomes" | tr '|' ' ')"; fi
if [ -n "$nomes" ]; then
  eco=$(grep -nE '^[^#]*\b(echo|printf|cat|tee)\b[^#]*\$\{?('"$nomes"')\b' "$F" | grep -v 'COPIA_FALTAM' || true)
  if [ -z "$eco" ]; then ok "nenhum echo/printf/cat mostra valor de segredo"; else falha "eco de segredo: $eco"; fi
  fora=$(grep -nE '\$\{\{[^}]*(secrets|env)\.('"$nomes"')' "$F" | grep -vE '^[0-9]+:[[:space:]]+[A-Z][A-Z0-9_]*: ' || true)
  if [ -z "$fora" ]; then ok "segredo não é interpolado em comando"; else falha "interpolação em comando: $fora"; fi
fi
nao_tem "sem set -x / --verbose (o registro de repositório público é visível a todos)" '(set -[a-z]*x|set -o xtrace|--verbose|pg_dump -v\b)'

# 3. Permissões mínimas.
tem "permissions: no topo" '^permissions:'
perm=$(awk '/^permissions:/{f=1;next} f&&/^[^[:space:]]/{f=0} f&&NF{print}' "$F" | sed 's/[[:space:]]*#.*//' | grep -v '^[[:space:]]*$')
if [ "$perm" = "  contents: read" ]; then ok "permissions = só contents: read"; else falha "permissions diferente de contents: read: [$perm]"; fi
# Só o job `avisar` tem permissões próprias, e só issues: write (abrir/comentar/fechar a ocorrência)
# mais actions: read (ler quais passos falharam).
job() { awk -v j="  $1:" '$0==j{f=1;next} f&&/^  [a-z_]+:[[:space:]]*$/{f=0} f{print}' "$F"; }
com_perm=$(grep -nE '^    permissions:' "$F" | cut -d: -f1 | paste -sd' ' -)
avisar_perm=$(job avisar | awk '/^    permissions:/{f=1;next} f&&/^    [a-z]/{f=0} f&&NF{print}' | sed 's/[[:space:]]*#.*//' | sed 's/^[[:space:]]*//' | sort | paste -sd'|' -)
n_perm=$(printf '%s\n' $com_perm | grep -c . || true)
if [ "$n_perm" = "1" ] && [ "$avisar_perm" = "actions: read|issues: write" ]; then ok "só o job avisar amplia permissões, e só com issues: write + actions: read"; else falha "permissões por job fora do esperado (blocos: $n_perm; avisar: [$avisar_perm])"; fi

# 4. Sem artefato (público).
nao_tem "sem upload-artifact / download-artifact" 'upload-artifact|download-artifact|actions/cache'

# 5. Gatilhos.
tem "gatilho agendado (schedule + cron)" '^[[:space:]]+- cron: '
tem "gatilho manual (workflow_dispatch)" '^[[:space:]]+workflow_dispatch:'

# 6. Passo de checagem dos segredos.
tem "passo de checagem dos segredos" 'name: .*[Cc]onferir os segredos'
tem "mensagem clara em português quando falta segredo" 'Faltam segredos'
tem "agendada sem segredo termina sem falhar (pronto=nao)" 'pronto=nao'
tem "manual sem segredo falha (exit 1)" 'exit 1'
tem "jobs seguintes só rodam se pronto" "needs.verificar.outputs.pronto == 'sim'"

# 7. Ações: só checkout, fixada por versão; nada de terceiros.
usos=$(grep -E '^[[:space:]]*-?[[:space:]]*uses:' "$F" | sed -E 's/.*uses:[[:space:]]*//; s/[[:space:]]*#.*//' | sort -u)
terceiros=$(echo "$usos" | grep -vE '^actions/checkout@v[0-9]+$' | grep -v '^$' || true)
if [ -z "$terceiros" ]; then ok "só actions/checkout@vN (nenhuma ação de terceiros)"; else falha "ação não permitida: $terceiros"; fi

# 8. Somente leitura na origem + cifra obrigatória + destino privado.
tem "pg_dump com conexão somente leitura" 'default_transaction_read_only=on'
nao_tem "nada de escrita no banco de produção" '(insert into|update [a-z_.]+ set|delete from|drop (table|database|schema)|truncate|alter (table|role|database)|create (table|database|role))[^|]*"\$COPIA_BANCO_URL"'
tem "cifra com age" 'age -r'
tem "envio ao armazenamento privado (aws s3 cp)" 'aws s3 cp'
tem "teste de restauração chama db/tools/copia-conferir.sh" 'db/tools/copia-conferir\.sh'
tem "retenção por db/tools/copia-retencao.sh" 'db/tools/copia-retencao\.sh'
tem "tempo limite nos jobs" 'timeout-minutes:'
tem "concorrência sem cancelar cópia em andamento" 'cancel-in-progress: false'

# 9. Destino: prefixo próprio e fixo; nunca o prefixo da cópia antiga.
PREFIXO_NOVO='estrata/db-backups/'
tem "prefixo próprio $PREFIXO_NOVO no fluxo" "$PREFIXO_NOVO"
nao_tem "prefixo antigo copias-diarias/ não é mais usado" 'copias-diarias'
solto=$(grep -hn 'db-backups' "$F" db/tools/copia-retencao.sh | grep -v '^[0-9]*:[[:space:]]*#' | grep -oE '.{0,8}db-backups' | grep -v 'estrata/db-backups' || true)
if [ -z "$solto" ]; then ok "toda menção a db-backups vem com o prefixo estrata/"; else falha "menção a db-backups sem estrata/: $solto"; fi
if grep -q "PREFIXO=\"$PREFIXO_NOVO\"" db/tools/copia-retencao.sh; then ok "retenção tem o prefixo fixo no script (não configurável)"; else falha "copia-retencao.sh sem PREFIXO fixo $PREFIXO_NOVO"; fi

# 10. Aviso de falha por ocorrência (issue), sem segredo e sem dado do banco.
AV=$(job avisar)
if [ -n "$AV" ]; then ok "job avisar existe"; else falha "job avisar não existe"; fi
if printf '%s\n' "$AV" | grep -q 'secrets\.'; then falha "o job avisar usa secrets.*"; else ok "nenhum secrets.* no job avisar"; fi
if printf '%s\n' "$AV" | grep -qE 'actions/checkout|--log|run view|COPIA_'; then falha "avisar não pode ler código, registros nem variáveis COPIA_*"; else ok "avisar não faz checkout, não lê registro e não toca COPIA_*"; fi
tem "título fixo da ocorrência" 'TITULO: "Cópia de segurança diária falhou"'
if [ "$(grep -c 'Cópia de segurança diária falhou' "$F")" = "1" ]; then ok "o título aparece uma só vez (constante)"; else falha "título repetido ou ausente"; fi
if printf '%s\n' "$AV" | grep -qE 'gh issue create' && printf '%s\n' "$AV" | grep -qE 'gh issue comment' && printf '%s\n' "$AV" | grep -qE 'gh issue close'; then ok "avisar abre, comenta e fecha"; else falha "avisar precisa de gh issue create, comment e close"; fi
if printf '%s\n' "$AV" | grep -q 'voltou ao normal'; then ok "comentário 'voltou ao normal'"; else falha "falta o comentário 'voltou ao normal'"; fi
tem "avisar roda mesmo com falha (always)" 'always\(\)'
tem "aviso só quando falha ou quando a cópia deu certo (pulada não abre ocorrência)" "needs\.copia\.result == 'success'"
if printf '%s\n' "$AV" | grep -qE 'GH_TOKEN: \$\{\{ github\.token \}\}'; then ok "usa só o token padrão da execução"; else falha "avisar deve usar GH_TOKEN: \${{ github.token }}"; fi

# 11. Os dois testes entram no job já exigido da verificação, sem job novo.
V=.github/workflows/verificacao.yml
if grep -q 'bash db/tests/copia_fluxo_test.sh' "$V" && grep -q 'db/tests/copia_conferir_test.sh' "$V"; then ok "verificacao.yml roda os dois testes da cópia"; else falha "verificacao.yml não roda os dois testes da cópia"; fi
if [ "$(awk '/^jobs:/{f=1;next} f' "$V" | grep -cE '^  [a-z_-]+:[[:space:]]*$')" = "7" ]; then ok "verificacao.yml continua com exatamente 7 jobs (os 5 exigidos, o roteiro de tela e o aplicativo de campo)"; else falha "verificacao.yml mudou a quantidade de jobs"; fi
if awk '/^  acesso:/{f=1;next} f&&/^  [a-z_]+:[[:space:]]*$/{f=0} f' "$V" | grep -q 'copia_conferir_test.sh'; then ok "os testes estão no job acesso (Suíte de acesso entre clientes)"; else falha "os testes devem estar no job acesso"; fi

echo
if [ "$FALHAS" -eq 0 ]; then echo "copia_fluxo_test: todas as regras passaram."; else echo "copia_fluxo_test: $FALHAS regra(s) falharam."; fi
exit "$FALHAS"
