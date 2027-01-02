# Operação

Este documento descreve os ambientes, as verificações automáticas, a publicação, a cópia de segurança e o diagnóstico de problemas do PaviTrack.Studio. Os procedimentos completos ficam em `docs/`. Aqui há o resumo e o link.

## Ambientes

| Ambiente | Como sobe | Onde está definido |
|---|---|---|
| Produção hospedada | Render, banco Neon, arquivos em armazenamento S3, e-mail Resend | `render.yaml`, `docs/publicacao.md` |
| Servidor próprio | Docker Compose com banco, autenticação, API, arquivos, proxy e correio | `deploy/servidor-proprio/` |
| Desenvolvimento local | Docker Compose (Windows e Mac, ou Linux) | `docker-compose.yml`, `docker-compose.server.yml` |
| Verificação automática | contêiner PostGIS no GitHub Actions | `.github/workflows/verificacao.yml` |
| Roteiro de tela | pilha própria de teste, projeto Docker `estrata_e2e` | `e2e/` |

O arquivo `render.yaml` define o serviço `pavicycle` em Docker, plano `free`, com `healthCheckPath: /api/health` e `autoDeploy: true`. Os segredos ficam só no painel da hospedagem.

A pilha do servidor próprio tem os serviços `db`, `migrar`, `migrar_login`, `auth`, `rest`, `arquivos`, `arquivos_init`, `app`, `proxy`, `correio` e `ferramentas` (`deploy/servidor-proprio/`). O proxy remove o cabeçalho `CF-Connecting-IP` (`deploy/servidor-proprio/Caddyfile`).

Para instalar, siga [docs/instalacao.md](../instalacao.md). Para as variáveis de ambiente, veja [docs/configuracao.md](../configuracao.md).

## Verificações automáticas

Existem 6 workflows em `.github/workflows/`. A tabela diz o que cada um impede.

| Arquivo | Quando roda | O que impede |
|---|---|---|
| `verificacao.yml` | pedido de mudança e push em `main` | código com erro de tipo, teste quebrado, build falho, RLS furado |
| `banco-producao.yml` | só manual | mudança no banco de produção sem conferência e sem ponto de restauração |
| `copia-diaria.yml` | todo dia 04:23 UTC e manual | ficar sem cópia do banco ou com cópia que não restaura |
| `imagem-producao.yml` | push em `main` com mudança em `app/**`, ou manual | publicar imagem que não sobe ou sem chave de mapa e Sentry |
| `espelhar-imagens.yml` | dia 1 de cada mês 05:17 UTC e manual | perder as imagens base de terceiros |
| `vigia-rotinas.yml` | todo dia 13:41 UTC | rotina agendada do aplicativo parada sem ninguém ver |

### verificacao.yml

O arquivo tem 250 linhas. Ele usa permissão `contents: read` e roda os jobs só quando o repositório é público. Os jobs são:

| Job | O que faz |
|---|---|
| `tipos-e-testes` | `tsc --noEmit` e `vitest run --pool=forks` |
| `movel` | tipos, testes e pacote JS do Android |
| `build` | `next build` |
| `acesso` | sobe PostGIS 17-3.5, aplica as migrações, roda a suíte RLS e os testes de scripts |
| `login` | testes de `auth/` |
| `auditoria` | `npm audit --omit=dev --json`, com `app/scripts/audit-gate.ts` |
| `roteiro-tela` | Playwright em 2 partes |

No job `acesso`, os testes de scripts ficam em `db/tests/`: `migrate_registro_test.sh`, `datum_0214_test.sh`, `raster_0217_test.sh`, `copia_fluxo_test.sh`, `copia_conferir_test.sh`, `copia_arquivos_test.sh`, `banco_producao_fluxo_test.sh`, `producao_scripts_test.sh` e `imagem_espelho_test.sh`.

O job `auditoria` bloqueia vulnerabilidade alta ou crítica sem exceção válida. A exceção exige pacote, GHSA, data limite (`ate`) e motivo, e vale até essa data. O arquivo é `app/audit-excecoes.json`.

### banco-producao.yml

Este workflow só roda por `workflow_dispatch`, na branch `main`, no ambiente `producao`. Ele pede `confirmacao` (4 dígitos) e `modo` (`conferir` ou `aplicar`). Os passos são: listar migrações pendentes, contar a trilha de auditoria, criar um ponto de restauração no Neon, rodar `db/tools/migrate.sh`, recarregar a Data API e conferir o resultado. Ele nunca restaura sozinho e não gera artefato. Veja [docs/mudanca-banco-producao.md](../mudanca-banco-producao.md).

### copia-diaria.yml

O workflow fica desligado até existirem os segredos. Ele faz um dump somente leitura, cifra com `age`, envia a um armazenamento privado em `estrata/db-backups/` e restaura numa base descartável para provar que a cópia funciona. Mantém 15 dias e sempre preserva as 3 mais novas. Abre ou fecha uma issue conforme o resultado. Não gera artefato.

### imagem-producao.yml

O workflow exige a variável `IMAGEM_APP_URL`. Ele constrói `app/Dockerfile.prod` e marca a imagem com `sha-<commit>` e `producao`. Antes de publicar, sobe a imagem e confere `/api/versao`, a chave do mapa e o DSN do Sentry em `/login`, e o cabeçalho CSP. Depois publica em `ghcr.io`.

### espelhar-imagens.yml e vigia-rotinas.yml

O primeiro copia para o `ghcr.io` as imagens listadas em `.github/imagens-espelho.txt`, com o script `.github/scripts/imagem-espelho.sh`. O segundo exige a variável `VIGIA_URL`, chama `/api/rotinas` 3 vezes e abre, atualiza ou fecha a issue "Rotina do aplicativo parada".

As verificações que a `main` exige estão em [`05-acesso-e-privacidade.md`](05-acesso-e-privacidade.md), seção "Uso de IA no desenvolvimento".

## Publicação e volta atrás

```mermaid
flowchart LR
  A["Pedido de mudança"] -->|dispara| B["verificacao.yml"]
  B -->|passa verde| C["Merge em main"]
  C -->|dispara| D["imagem-producao.yml"]
  C -->|dispara| E["Deploy do host"]
  D -->|publica imagem| F["ghcr.io"]
  G["banco-producao.yml"] -->|aplica migrações| H["Banco de produção"]
  E -->|sobe versão| I["Aplicativo"]
```

Resumo do caminho (detalhe em [docs/publicacao.md](../publicacao.md) e [docs/atualizacao.md](../atualizacao.md)):

1. O pedido de mudança passa nas verificações. A mantenedora faz o merge em `main` (`CONTRIBUTING.md`).
2. O push em `main` dispara a imagem e o deploy do host.
3. As migrações vão primeiro. O workflow `banco-producao.yml` aplica as pendentes, com ponto de restauração.
4. O aplicativo sobe com o número de versão `AAAAMMDD.HHmm`, lido em `/api/versao`.

Para voltar atrás no código, use a imagem anterior `ghcr.io/<dono>/estrata-app:sha-<commit>` (`docs/publicacao.md`). Peça ao host uma nova publicação depois de cada build.

As migrações não têm passo de reversão (`docs/atualizacao.md`). Para desfazer uma mudança de banco, a mantenedora decide usar o ponto de restauração do Neon, nomeado `antes-<primeira versão pendente>-<data UTC>`.

> **Revisão do responsável:** `docs/atualizacao.md` diz que a volta atrás só de código não foi exercitada no ensaio. Fazer um ensaio e registrar o resultado.

## Banco em produção

A produção usa Postgres no Neon, com RLS e Data API. As migrações ficam em `db/migrations/` (100 arquivos: `0001` e de `0176` a `0274`). O script `db/tools/migrate.sh` aplica as pendentes e registra cada uma em `supabase_migrations`.

Este documento não repete o procedimento. Veja [docs/mudanca-banco-producao.md](../mudanca-banco-producao.md): ele traz a seção 4, com a tabela de falhas, e diz que a restauração é decisão do dono.

## Cópia e restauração

A cópia diária roda por `.github/workflows/copia-diaria.yml` e é testada por restauração a cada execução. O detalhe, com as causas de falha, está em [docs/backup.md](../backup.md), seções 5 e 6.

O documento avisa três limites:

1. O GitHub desativa workflows agendados após 60 dias sem atividade no repositório.
2. A cópia do banco não cobre os arquivos enviados (fotos e anexos). Eles têm cópia própria, cifrada, feita por `db/tools/copia-arquivos.sh` num servidor à parte (seção 7 do mesmo guia). Ela só roda depois que o responsável cria a chave de leitura e agenda.
3. A cópia não guarda os segredos `CONTA_EMAIL_PEPPER` e `BETTER_AUTH_SECRET`.

> **Revisão do responsável:** guardar `CONTA_EMAIL_PEPPER` e `BETTER_AUTH_SECRET` em cofre separado. Sem eles, a restauração de contas e as sessões não funcionam.

## Saúde, versão e registros

| Rota | Resposta | Arquivo |
|---|---|---|
| `/api/health` | 200 `{ok, db:"up", latenciaMs}` ou 503 | `app/app/api/health/route.ts` |
| `/api/versao` | `{versao}` do `NEXT_PUBLIC_BUILD_NUMBER` | `app/app/api/versao/route.ts` |
| `/api/rotinas` | `ok`, `parada` ou `com_falha` | `app/app/api/rotinas/route.ts` |

A rota `/api/health` abre uma conexão própria (`DATABASE_URL_ADMIN` ou `NEON_DATABASE_URL`) e chama `select public.health_ping()`. O resultado fica em cache por 15 segundos. Ela devolve 503 com `db:"down"` ou `"unreachable"` se o banco falhar. Em produção, sem `NEXT_PUBLIC_APP_URL`, devolve 503 com `config:"NEXT_PUBLIC_APP_URL"`.

A rota `/api/rotinas` guarda a resposta por 60 segundos e lê `rotinas_situacao()`.

O componente `app/components/shell/AvisoVersaoNova.tsx` mostra "Há uma versão nova do sistema" quando `/api/versao` muda. O número local é "dev".

O Sentry só liga no servidor em produção: `MONITORAMENTO_ATIVO=1` ou `true`, ou `RENDER=true` se a primeira não existir (`app/lib/sentry.ts`). Os logs usam pino com máscara (`app/lib/logger.ts`). Veja o que é mascarado em `05-acesso-e-privacidade.md`.

As rotinas dentro do processo são: limpeza de proteção de acesso, purga de fotos, prazo de guarda das cargas, aviso de prazo de NC e resumo semanal de NC (`app/instrumentation.ts`).

## Problemas comuns

Cada linha vem de um documento ou do código citado.

| Sintoma | Causa | O que fazer |
|---|---|---|
| `/api/health` devolve 503 com `config` | falta `NEXT_PUBLIC_APP_URL` | definir a variável e subir de novo (`app/app/api/health/route.ts`) |
| `/api/health` devolve 503 com `db` | banco fora do ar ou URL errada | conferir a URL do banco e a rede (`docs/instalacao.md`) |
| Erro `PGRST202` após migração | Data API não recarregou o esquema | rodar `notify pgrst, 'reload schema'` (`docs/atualizacao.md`) |
| Tela de login indisponível (503) | serviço de autenticação fora | subir o serviço `auth` e ver os logs (`app/middleware.ts`) |
| Usuário volta ao login após 1 hora | tempo de inatividade | entrar de novo (`app/lib/session-timeout.ts`) |
| Mensagem de muitas tentativas no login | limite ou espera crescente | aguardar a janela e tentar de novo (`app/lib/neon/auth-actions.ts`) |
| Erro `UNABLE_TO_GET_ISSUER_CERT_LOCALLY` | cadeia de certificados não confiada | seguir `docs/instalacao.md` |
| Faltam tabelas `neon_auth` | serviço de autenticação não migrou | rodar o passo `migrar_login` (`docs/instalacao.md`) |
| E-mail não chega | provedor de e-mail não configurado | conferir as variáveis de e-mail (`docs/instalacao.md`) |
| Mapa indisponível | chave do mapa ausente | definir a chave (`docs/instalacao.md`) |
| Porta 443 ocupada | outro serviço usa a porta | liberar a porta (`docs/instalacao.md`) |
| Cópia diária não roda | GitHub desligou o agendamento após 60 dias | rodar o workflow à mão (`docs/backup.md`) |
| Issue "Cópia diária das fotos parada" | a cópia não termina bem há mais de 36 horas | ver o registro no servidor da cópia (`docs/backup.md`, seção 7) |
| Issue "Rotina do aplicativo parada" | `/api/rotinas` devolveu `parada` | ver os logs do app (`.github/workflows/vigia-rotinas.yml`) |
| Mensagem sobre esquema da Data API ao gerir usuário | esquema não recarregado | recarregar a Data API (`app/lib/admin/usuario/actions.ts`) |
| Falha ao aplicar migração em produção | ver tabela de falhas | seguir a seção 4 de `docs/mudanca-banco-producao.md` |
