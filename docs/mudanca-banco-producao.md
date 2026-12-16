# Mudança de banco na produção

Este guia vale para quem usa o Neon como banco de produção e quer aplicar migrations por um fluxo do GitHub. O fluxo é `.github/workflows/banco-producao.yml`. Ele só roda quando alguém o aciona à mão.

O fluxo faz, nesta ordem, e para no primeiro erro:

1. Confere as migrations pendentes (`migrate.sh --dry-run`).
2. Cria um ponto de restauração no Neon (um ramo sem computação).
3. Aplica as migrations.
4. Recarrega o cache da Data API do Neon.
5. Confere o resultado, só lendo.
6. Escreve um resumo na página da execução.

O fluxo **nunca restaura sozinho**. Restaurar é decisão de quem administra.

Para o passo a passo manual, sem o fluxo, veja [`atualizacao.md`](atualizacao.md), seção 3.

## 1. Cadastrar o ambiente e os segredos (uma vez)

Quem administra o repositório faz isto. Os valores nunca entram em arquivo do repositório.

### 1.1 Criar o ambiente `producao`

1. Abra o repositório no GitHub.
2. Clique em **Settings**.
3. Clique em **Environments**.
4. Clique em **New environment**.
5. Digite `producao` (sem acento, minúsculas) e clique em **Configure environment**.
6. Em **Deployment branches and tags**, escolha **Selected branches and tags** e adicione `main`.

### 1.2 Exigir aprovação (opcional)

Faça isto se quiser que uma pessoa aprove cada execução.

1. No ambiente `producao`, marque **Required reviewers**.
2. Digite o nome de quem aprova e clique em **Save protection rules**.

Sem isto, qualquer pessoa com permissão de escrita no repositório aciona o fluxo. Com isto, o fluxo espera a aprovação antes de ler os segredos. Não precisa mudar nenhum arquivo.

### 1.3 Cadastrar os 5 segredos

No ambiente `producao`, em **Environment secrets**, clique em **Add environment secret** para cada linha. Use **Environment secrets**, não os segredos do repositório.

| Nome (exato) | O que é | De onde tirar no Neon |
|---|---|---|
| `PRODUCAO_BANCO_URL` | Endereço de conexão do banco de produção, com o papel dono do banco. | Console do Neon, projeto de produção, botão **Connect**. Escolha o ramo de produção, o banco e o papel dono. **Desligue** a opção "Connection pooling". Copie o endereço que começa com `postgresql://`. |
| `PRODUCAO_NEON_API_KEY` | Chave da API do Neon. | Console do Neon, menu da conta, **Account settings**, **API keys**, **Create new API key**. Guarde a chave na hora: o Neon só a mostra uma vez. |
| `PRODUCAO_NEON_PROJECT_ID` | Identificador do projeto de produção. | Console do Neon, projeto, **Settings**, **General**, campo **Project ID**. |
| `PRODUCAO_NEON_BRANCH_ID` | Identificador do ramo de produção (começa com `br-`). | Console do Neon, projeto, **Branches**, clique no ramo de produção, campo **ID**. |
| `PRODUCAO_NEON_DATABASE` | Nome do banco dentro do ramo. | Console do Neon, projeto, **Branches**, ramo de produção, aba **Databases**. |

Cada segredo vira uma linha no cadastro: digite o nome, cole o valor e clique em **Add secret**.

### 1.4 Permissão da chave da API

A chave precisa de duas ações no projeto de produção: **criar ramo** e **alterar a Data API do ramo** (recarregar o cache). Ela não precisa apagar ramo nem projeto.

- Se o Neon oferecer chave restrita a um projeto, use essa, limitada ao projeto de produção.
- Se não oferecer, use a chave de uma conta que só tenha acesso a esse projeto.
- CONFERIR: a documentação do Neon que foi lida não lista permissão por ação para chaves. Se o Neon recusar a ação no teste do item 2, a mensagem de erro do passo diz qual.

### 1.5 Proteções para um repositório público

- Não crie fluxo que use `pull_request_target` e leia segredos.
- Não cadastre estes valores como segredo do repositório. Eles ficam só no ambiente `producao`.
- Em **Settings**, **Actions**, **General**, em **Fork pull request workflows from outside collaborators**, escolha **Require approval for all outside collaborators**.
- Não troque `workflow_dispatch` por outro gatilho neste fluxo. O teste `db/tests/banco_producao_fluxo_test.sh` falha se isso acontecer.

## 2. Acionar em modo `conferir`

Este modo só lê. Ele não muda nada e não cria ponto de restauração.

1. Confirme que a migration nova está em `main`.
2. No GitHub, clique em **Actions**.
3. Clique em **Mudança de banco na produção**, na lista da esquerda.
4. Clique em **Run workflow**.
5. Em **Use workflow from**, deixe `main`.
6. Em **Versão FINAL esperada**, digite a versão da **última** migration pendente. Exemplo: `0199`.
7. Em **modo**, deixe `conferir`.
8. Clique em **Run workflow** (botão verde).
9. Abra a execução e leia o **Resumo**.

Esperado: "Seriam aplicadas as migrations de NNNN a NNNN. Nada foi mudado."

Se a última pendente não for a versão digitada, o fluxo recusa e não muda nada.

## 3. Acionar em modo `aplicar`

1. Repita os passos 2 a 6 do modo `conferir`.
2. Em **modo**, escolha `aplicar`.
3. Clique em **Run workflow**.
4. Se o ambiente exige aprovação, a pessoa que aprova abre a execução e clica em **Review deployments**, depois em **Approve and deploy**.
5. Espere a execução terminar e leia o **Resumo**.
6. Aguarde a implantação do aplicativo e rode a conferência da produção.

O ponto de restauração tem o nome `antes-<primeira versão pendente>-<data UTC>`. Exemplo: `antes-0197-20261216`. Ele aparece em **Branches** no Console do Neon. Dois acionamentos no mesmo dia com a mesma primeira versão pendente dão o mesmo nome: o segundo aborta.

Mantenha o ponto de restauração até a produção estar conferida. Apague-o depois no Console do Neon.

## 4. Se falhar

Cada passo para a execução no primeiro erro. Leia o texto do passo que ficou vermelho.

| Passo que falhou | O que significa | O que fazer |
|---|---|---|
| Recusar qualquer ramo que não seja main | Você acionou a partir de outro ramo. | Rode de novo e escolha `main` em **Use workflow from**. |
| Conferir a versão digitada e o modo | A versão não tem 4 dígitos. | Digite de novo. Exemplo: `0199`. |
| Esconder as partes do endereço | Falta o segredo `PRODUCAO_BANCO_URL`. | Cadastre no ambiente `producao` (item 1.3). |
| Conferir as migrations pendentes | O `migrate.sh` recusou (lacuna, nome trocado, banco inacessível) ou a última pendente não é a versão digitada. | Leia a mensagem. Nada foi mudado. Corrija a causa e rode de novo. Veja [`atualizacao.md`](atualizacao.md), seção 4. |
| Contar a trilha de auditoria antes | O banco não respondeu. | Confira `PRODUCAO_BANCO_URL`. Nada foi mudado. |
| Criar o ponto de restauração | Já existe ramo com o mesmo nome, a chave não tem permissão ou o Neon recusou. | Nada foi mudado no banco. Se o ramo já existe e é de uma execução anterior que parou, confira no Console do Neon e apague-o ou espere o dia seguinte. Se for permissão, veja o item 1.4. |
| Aplicar as migrations | Uma migration deu erro. Ela roda numa transação: a que falhou não deixa rastro. As anteriores desta execução podem ter sido aplicadas. | Leia o erro. O ponto de restauração existe. Corrija a migration e rode de novo, ou decida restaurar (item 5). O fluxo **não** restaura. |
| Recarregar o cache da Data API | As migrations já estão aplicadas, mas o Neon recusou a recarga. | No Console do Neon: **Postgres database**, **Data API**, **Refresh schema cache**. Depois teste uma tela que usa a função nova. |
| Conferência final | A última versão registrada não é a digitada, ou a contagem da trilha de auditoria mudou. | Veja os dois números no registro. A trilha também cresce com o uso normal do sistema durante a execução; confirme isso antes de agir. Se a versão não bate, trate como falha da aplicação. |

## 5. Restaurar a partir do ponto de restauração

Restaurar é decisão de quem administra, depois de olhar o estrago. O fluxo não faz isto.

1. Pare quem usa o sistema, se possível.
2. Leia a documentação do Neon: [Branch restore](https://neon.com/docs/guides/branch-restore).
3. No Console do Neon, abra **Branches**, escolha o ramo de produção e use a opção de restaurar a partir de outro ramo. Escolha o ponto de restauração `antes-...`.
4. Depois de restaurar, o registro `supabase_migrations.schema_migrations` volta ao estado de antes. Volte também o código para a versão anterior (veja [`atualizacao.md`](atualizacao.md), seção 5).
5. Recarregue o cache da Data API (Console, **Data API**, **Refresh schema cache**).

Dados gravados depois da criação do ponto de restauração se perdem na restauração. Pese isso antes.
