# Atualização

Como passar uma instalação existente para uma versão mais nova do código. A versão suportada é o ramo `main`.

O banco muda por **migrations numeradas** (`db/migrations/`). O aplicativo e o serviço de login mudam por imagens novas. Não existe migration de volta: se algo der errado depois de aplicar uma migration, o caminho é restaurar o backup ([`backup.md`](backup.md)).

## 1. Antes de começar

1. Leia o [`CHANGELOG.md`](../CHANGELOG.md): procure variáveis novas, mudanças que exigem ação (marcadas com "AÇÃO DO INSTALADOR") e migrations novas.
2. Faça o backup do banco e dos arquivos. Use o script cifrado ([`backup.md`](backup.md), seção 5), que não leva o `.env`; guarde o `.env` à parte. A cópia manual da seção 2 do mesmo guia também serve, mas não é cifrada. Não pule este passo quando há migration nova.
3. Confira se há variável nova em [`configuracao.md`](configuracao.md) que a sua instalação ainda não define.

## 2. Servidor próprio (`deploy/servidor-proprio/`)

Os comandos rodam em `deploy/servidor-proprio/`.

1. Baixe o código novo.

   ```bash
   git pull
   ```

2. Veja o que o banco aplicaria, sem aplicar. O serviço `migrar` lê as migrations da **pasta do clone**, não de uma imagem. Por isso este passo vem **depois** do `git pull`: antes dele o comando só veria o código velho. O comando usa o serviço `migrar` da própria pilha, que já tem a rede, o código das migrations e as senhas:

   ```bash
   docker compose run --rm --no-deps --entrypoint bash migrar -c \
     'cd /repo && db/tools/migrate.sh --dry-run "postgresql://postgres:${POSTGRES_PASSWORD}@db:5432/${POSTGRES_DB}"'
   ```

   Saída com nada pendente: `migrate: dry-run: 0 migration(s) seriam aplicada(s).` Com migration nova aparece também uma linha `→ 0177_assunto (dry-run: seria aplicada)`. Se o comando abortar, **pare**: leia a mensagem (seção 4) e não siga.

3. Reconstrua e suba. O `up` reconstrói as imagens, aplica as migrations pendentes do produto (serviço `migrar`) e as do login (serviço `migrar_login`) antes de subir o login, a API de dados e o aplicativo. Os dois serviços são idempotentes.

   ```bash
   docker compose up -d --build
   ```

   Se você usa o servidor de e-mail de teste, acrescente `--profile correio`.

   **Tempo de parada.** No ensaio, numa instalação pequena, o `up -d --build` levou de 1 min 12 s a 1 min 20 s. O aplicativo ficou saudável cerca de 20 a 30 s depois do fim do comando. Conte então com **cerca de 2 minutos** de indisponibilidade. A primeira construção de uma versão com muitas mudanças, ou numa máquina sem cache, leva mais. Avise os usuários e escolha uma hora sem uso. Se a cópia de segurança do passo 2 da seção 1 também parar o sistema, some o tempo dela ([`backup.md`](backup.md), seção 5: de 26 s a 52 s no ensaio).

4. Confira.

   ```bash
   docker compose ps
   docker compose exec app wget -qO- http://127.0.0.1:3000/api/health
   ```

   Esperado: serviços `healthy` e `{"ok":true,"db":"up",...}`.

   Confira também a versão do banco. A última versão registrada deve ser a da última migration da pasta `db/migrations/`:

   ```bash
   docker compose exec -T db psql -U postgres -d "${POSTGRES_DB:-estrata}" -tA -c "select max(version) from supabase_migrations.schema_migrations"
   ```

   Este comando ainda não prova que as telas funcionam. Confira o passo 5 e abra uma tela que a versão nova mudou ([`CHANGELOG.md`](../CHANGELOG.md) diz quais).

5. Confira se o serviço de dados (PostgREST) enxergou o esquema novo. O `/api/health` **não** pega isto: ele só testa o banco.

   O `db/tools/migrate.sh` avisa o serviço de dados (`notify pgrst, 'reload schema'`) ao aplicar pelo menos uma migration, e o serviço `rest` já escuta esse canal. Se o aviso não chegar (por exemplo, o `rest` estava reiniciando), o serviço continua com o esquema antigo: função nova responde `PGRST202` e telas que a usam mostram "O sistema foi atualizado e o serviço de dados ainda não recarregou". Para conferir, procure o erro no log:

   ```bash
   docker compose logs --since 10m rest | grep -c PGRST202
   ```

   Esperado: `0`. Se der mais que zero, force a recarga:

   ```bash
   docker compose exec -T db psql -U postgres -d "${POSTGRES_DB:-estrata}" -c "notify pgrst, 'reload schema'"
   ```

   Se ainda falhar, reinicie o serviço: `docker compose restart rest`.

### O login tem migrations próprias

As tabelas do login (esquema `neon_auth`) não são migrations numeradas do produto. Elas ficam em `auth/migracoes/` e o serviço `migrar_login` as aplica sozinho a cada `up`, com registro em `neon_auth._migracoes`. Para rodar à mão, com a conexão do dono do banco: `AUTH_MIGRACAO_URL=postgresql://... npm run migrar`, dentro de `auth/`.

### O que rotacionar

| O quê | Como |
|---|---|
| `POSTGRES_PASSWORD` | Troque antes no banco (`docker compose exec -T db psql -U postgres -c "alter role postgres password 'NOVA'"`), depois no `.env`, e rode `docker compose up -d`. O serviço `migrar` reaplica as senhas dos outros papéis. |
| `REST_SENHA`, `AUTH_DB_SENHA` | Troque no `.env` e rode `docker compose up -d`. O `migrar` define a nova senha no papel. |
| `STORAGE_S3_ACCESS_KEY_ID`, `STORAGE_S3_SECRET_ACCESS_KEY` | Troque no `.env` e recrie os serviços: `docker compose up -d --force-recreate arquivos app`. |
| Chave de assinatura do login | Rotaciona sozinha a cada 90 dias (`AUTH_JWKS_ROTACAO_DIAS`). A chave antiga vale por mais 2 dias (`AUTH_JWKS_GRACA_DIAS`). Nada a fazer. |
| `BETTER_AUTH_SECRET` | Trocar invalida as chaves de assinatura guardadas no banco: é preciso apagá-las (`delete from neon_auth.jwks`) e todos precisam entrar de novo. Faça só se o segredo vazou. |
| **`CONTA_EMAIL_PEPPER`** | **Nunca.** Perder ou trocar torna irrecuperáveis as contas canceladas. |

## 3. Serviços gerenciados

A ordem importa: **a migration vai antes do código que depende dela.** Uma migration que o código antigo tolera pode ir antes sem risco.

1. Faça o backup do banco com os recursos do provedor e guarde as variáveis de ambiente atuais.
2. Num clone atualizado do repositório (`git pull`), com `psql` (versão 16 ou mais nova) instalado, veja o que seria aplicado:

   ```bash
   db/tools/migrate.sh --dry-run "postgresql://dono:SENHA@host/banco"
   ```

3. Aplique, **uma pessoa, à mão, com a conexão do dono do banco**, e confira a saída. No Neon, também dá para aplicar por um fluxo do GitHub, com ponto de restauração e recarga da Data API automáticos: veja [`mudanca-banco-producao.md`](mudanca-banco-producao.md). Aplicação à mão:

   ```bash
   db/tools/migrate.sh "postgresql://dono:SENHA@host/banco"
   ```

   O script aplica o chão de plataforma (idempotente), depois cada migration pendente; cada uma roda e se registra na mesma transação. Se uma falhar, nada dela fica no banco e o script para.

   Procure na saída a linha `WARNING: 0217: NÃO foi possível fechar as N funções da extensão postgis_raster`. Em banco hospedado, em que o fornecedor é o dono dessas funções, ela é esperada: não é erro e não interrompe as migrations. Significa que as funções do raster seguem executáveis por quem não entrou, e só o fornecedor pode fechá-las. Peça isso a ele, ou aceite e registre o risco. Para conferir o estado, use o SQL da seção da `0217` em [`banco.md`](banco.md): o resultado deve ser 0 quando as funções estão fechadas. Em servidor próprio a migration fecha tudo, e uma falha de privilégio para o script com o erro 42501.
4. Construa a imagem nova e publique-a ([`instalacao.md`](instalacao.md), caminho B, passos 6 e 7). Confira `GET /api/health`.

   No Neon com Data API, atualize também o cache do esquema da Data API. A documentação do Neon (página de solução de problemas da Data API) manda usar, no Console, **Postgres database > Data API > Refresh schema cache**, e lista tabelas e colunas novas como motivo; a página de referência da CLI traz o comando `neon data-api refresh-schema` (`--project-id`, `--branch`, `--database`). Essa documentação não cita função nova nem diz que o `notify pgrst` do `migrate.sh` chega à Data API gerenciada; por isso, depois de uma migration que cria função, use o botão ou o comando e teste a tela que usa a função. Em outro serviço gerenciado com PostgREST, siga a documentação do provedor para recarregar o esquema.
5. Se o serviço de login gerenciado exigir mudança, siga a documentação do provedor. O aplicativo não depende de versão específica do login além do contrato descrito em [`instalacao.md`](instalacao.md).

## 4. A regra de numeração que protege o banco

O `db/tools/migrate.sh` confere a pasta e o registro **antes** de aplicar qualquer coisa. Ele aborta, sem tocar no banco, nestes casos:

- a primeira migration não é a `0001` (a base);
- a numeração depois da `0001` não começa em `0176` ou tem lacuna (`0176`, `0177`, `0178`, `0179` e assim por diante, sem pular);
- existe arquivo `0002` a `0175`: essa faixa é reservada e nunca se usa;
- há duas migrations com a mesma versão;
- uma versão já registrada no banco tem **nome diferente** do arquivo (sinal de que a migration foi editada depois de aplicada, ou de que o banco é de outra linha de código). A mensagem mostra os dois nomes e nada é aplicado.

Consequências para quem usa e para quem contribui:

- **Nunca edite uma migration já aplicada.** Crie uma nova.
- O registro fica em `supabase_migrations.schema_migrations` (o nome do esquema é histórico e permanece).
- `--dry-run` não aplica o chão de plataforma, não cria o registro e não aplica nada: só lê o banco e imprime o plano. Use sempre antes.
- Banco de uma instalação antiga, que já tem o registro das versões `0001` a `0175` da numeração anterior: o script imprime `base considerada aplicada` e segue com a `0176` em diante. Em instalação nova isso não aparece.

Detalhes do funcionamento do script e do teste que o cobre: [`banco.md`](banco.md).

## 5. Se algo der errado

1. Não rode a migration de novo às cegas. Leia a mensagem do script.
2. Se a migration falhou, ela não deixou rastro no banco (transação única). Corrija a causa e repita.
3. Se o aplicativo novo não sobe, não há como desfazer a migration. Restaure o backup ([`backup.md`](backup.md), seção 3) e volte ao código anterior (`git checkout` da versão anterior e `docker compose up -d --build`).

Se a versão nova não trouxe nenhuma migration (o `--dry-run` do passo 2 disse "0 migration(s)") e só o código deu problema, **não precisa restaurar o banco**. Volte o código e reconstrua:

```bash
git checkout <versão anterior>
docker compose up -d --build
```

Este caminho não foi exercitado no ensaio. Se você reconstruir `app` com outro `APP_URL` no `.env`, o endereço antigo continua gravado na imagem até o `--build`.

## 6. O que este guia não cobre

- Atualização de versão **maior** do Postgres (por exemplo 17 para 18).
- Atualização sem parada (o `up` recria o aplicativo e há alguns segundos de indisponibilidade).
- Migração entre os dois caminhos de instalação (servidor próprio e serviços gerenciados).
