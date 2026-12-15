# Backup e restauração

Este guia vale para a pilha de servidor próprio (`deploy/servidor-proprio/`). Quem usa serviços gerenciados faz o backup do banco e do bucket pelos recursos do provedor e guarda por conta própria o que está na seção 1, itens 3 e 4.

Os comandos abaixo rodam em `deploy/servidor-proprio/`. Eles usam o nome de projeto padrão `estrata` (variável `PROJETO`) e o banco `estrata` (variável `POSTGRES_DB`). Se você mudou esses valores, troque os nomes nos comandos.

## 1. O que precisa de backup

| # | O quê | Onde está | Por que |
|---|---|---|---|
| 1 | **Banco de dados** | volume `estrata_dbdata` (serviço `db`) | Tudo o que o sistema sabe: empresas, obras, fichas, ensaios, usuários. Inclui o esquema `neon_auth` (contas, sessões e as chaves de assinatura do login). |
| 2 | **Arquivos** | volume `estrata_arquivos` (serviço `arquivos`) | Fotos, anexos e relatórios. O banco guarda só o caminho. |
| 3 | **O arquivo `.env`** | `deploy/servidor-proprio/.env` | Os segredos. Sem eles o banco restaurado não abre. |
| 4 | **O segredo que nunca se troca**: `CONTA_EMAIL_PEPPER` | dentro do `.env` | Veja abaixo. |

O que **não** precisa de backup: o volume `estrata_jwks` (o login o regrava a partir do banco), os volumes do proxy (`estrata_proxy_data`, `estrata_proxy_config`, `estrata_proxy_ca`; o proxy obtém os certificados de novo, mas o Let's Encrypt limita as emissões por semana, então não reconstrua à toa) e as imagens (o `docker compose up --build` as reconstrói).

### Os segredos do `.env`

- **`CONTA_EMAIL_PEPPER`: nunca troque e nunca perca.** Ele protege o único rastro do e-mail de uma conta cancelada (um HMAC). Se for perdido ou mudar, as contas canceladas deixam de ser reconhecíveis e não voltam. Os backups do banco **não** o contêm. Guarde cópia dele fora do servidor, separada do banco.
- **`BETTER_AUTH_SECRET`**: cifra as chaves de assinatura do login guardadas no banco. Um banco restaurado só abre essas chaves com o mesmo valor. Perdê-lo não perde dados, mas obriga a apagar as chaves (`neon_auth.jwks`) e desloga todos. Guarde também.
- As senhas do banco (`POSTGRES_PASSWORD`, `REST_SENHA`, `AUTH_DB_SENHA`) e as chaves do armazenamento (`STORAGE_S3_*`) podem ser trocadas depois ([`atualizacao.md`](atualizacao.md), seção "O que rotacionar"), mas o `.env` guardado precisa estar em dia com o servidor.

Guarde o `.env` e o dump do banco em lugares diferentes: quem tem os dois tem tudo. Proteja a cópia com senha (por exemplo, `gpg --symmetric`) e confira as permissões (`chmod 600`).

## 2. Como fazer o backup

Faça com o aplicativo parado por alguns minutos, para o banco e os arquivos ficarem coerentes entre si.

```bash
cd deploy/servidor-proprio
mkdir -p backup
carimbo=$(date +%Y%m%d-%H%M)

docker compose stop app

# 1. Banco: formato personalizado do pg_dump, comprimido.
docker compose exec -T db sh -c 'pg_dump -U postgres -Fc -d "$POSTGRES_DB"' > "backup/banco-$carimbo.dump"

# 2. Arquivos: cópia do volume, com o armazenamento parado.
docker compose stop arquivos
docker run --rm -v estrata_arquivos:/data:ro -v "$PWD/backup":/backup \
  alpine tar czf "/backup/arquivos-$carimbo.tgz" -C /data .
docker compose start arquivos

# 3. Segredos: cópia do .env (leve para fora do servidor).
cp -p .env "backup/env-$carimbo"

docker compose start app
```

Confira que o dump é legível (lista o conteúdo, não altera nada):

```bash
docker compose exec -T db pg_restore --list < "backup/banco-$carimbo.dump" | head
```

Leve a pasta `backup/` para fora do servidor. Um backup que mora no mesmo disco do banco não protege contra falha do disco. Sugestão de retenção: um por dia durante 7 dias e um por semana durante 4 semanas.

## 3. Como restaurar

### Restauração completa num servidor novo (ou vazio)

1. Instale a pilha como no caminho A de [`instalacao.md`](instalacao.md), **até gerar o `.env`**, mas não rode o passo de criar a primeira empresa. Use a mesma versão do código do backup, ou uma mais nova (o `up` do passo 7 aplica as migrations novas).
2. Troque o `.env` gerado pelo `.env` guardado (o dos segredos do backup). Esta é a parte que garante que o `BETTER_AUTH_SECRET` e o `CONTA_EMAIL_PEPPER` são os mesmos.

   ```bash
   cp backup/env-20261201-0300 .env && chmod 600 .env
   ```

3. Suba só o banco e crie os papéis do banco. O serviço `migrar` aplica a base e define as senhas dos papéis a partir do `.env`; a restauração precisa que os papéis existam.

   ```bash
   docker compose up -d --wait db
   docker compose run --rm migrar
   ```

4. Recrie o banco e restaure o dump.

   ```bash
   docker compose exec -T db psql -U postgres -d postgres \
     -c "drop database estrata with (force)" -c "create database estrata"
   docker compose exec -T db pg_restore -U postgres -d estrata --exit-on-error < backup/banco-20261201-0300.dump
   ```

   `--exit-on-error` faz o comando parar no primeiro erro. Sem mensagem de erro e com código de saída 0, a restauração foi completa.

5. Restaure os arquivos. Crie o volume (sem iniciar o serviço) e extraia o conteúdo nele.

   ```bash
   docker compose up --no-start arquivos
   docker run --rm -v estrata_arquivos:/data -v "$PWD/backup":/backup:ro \
     alpine tar xzf /backup/arquivos-20261201-0300.tgz -C /data
   ```

6. Suba o resto.

   ```bash
   docker compose up -d --build
   ```

   O login regrava o arquivo de chaves a partir do banco restaurado, e só consegue abri-las se o `BETTER_AUTH_SECRET` é o mesmo do servidor de origem.

7. Confira: `docker compose exec app wget -qO- http://127.0.0.1:3000/api/health` responde `{"ok":true,"db":"up",...}`, e um usuário conhecido entra e abre uma foto antiga.

### Restaurar só o banco no mesmo servidor

Pare o que usa o banco, recrie-o e restaure (passos 4 do roteiro acima), depois suba de novo:

```bash
docker compose stop app auth rest
docker compose exec -T db psql -U postgres -d postgres \
  -c "drop database estrata with (force)" -c "create database estrata"
docker compose exec -T db pg_restore -U postgres -d estrata --exit-on-error < backup/banco-20261201-0300.dump
docker compose up -d
```

Os papéis do banco já existem neste caso (eles pertencem ao servidor, não ao banco).

### Restaurar só os arquivos no mesmo servidor

```bash
docker compose stop app arquivos
docker compose rm -f arquivos
docker volume rm estrata_arquivos
docker compose up --no-start arquivos
docker run --rm -v estrata_arquivos:/data -v "$PWD/backup":/backup:ro \
  alpine tar xzf /backup/arquivos-20261201-0300.tgz -C /data
docker compose up -d
```

## 4. Como testar a restauração

Um backup só vale se alguém já o restaurou. Faça este teste depois do primeiro backup e depois de cada mudança de versão grande. Ele não toca no banco em uso.

**Banco**, num banco temporário do mesmo servidor:

```bash
docker compose exec -T db psql -U postgres -d postgres -c "create database teste_restauracao"
docker compose exec -T db pg_restore -U postgres -d teste_restauracao --exit-on-error < backup/banco-20261201-0300.dump
docker compose exec -T db psql -U postgres -d teste_restauracao -tA \
  -c "select count(*) from information_schema.tables where table_schema = 'public'" \
  -c "select max(version) from supabase_migrations.schema_migrations"
docker compose exec -T db psql -U postgres -d postgres -c "drop database teste_restauracao"
```

Compare a contagem de tabelas e a última versão de migration com as do banco em uso (consulte-as com os mesmos comandos, trocando `teste_restauracao` por `estrata`). Devem ser iguais.

**Arquivos**, listando o conteúdo do pacote:

```bash
tar tzf backup/arquivos-20261201-0300.tgz | head
```

Para um teste completo, restaure o pacote num servidor de ensaio e abra uma foto antiga pela tela.

## 5. O que este guia não cobre

- Backup automático e agendado da pilha de servidor próprio (use `cron` ou o agendador do servidor, chamando os comandos da seção 2), cópia para fora do servidor, criptografia e rotação dos backups: ficam com quem opera. Para o banco em serviço gerenciado, veja a seção 6.
- Restauração a um ponto no tempo (PITR) e replicação do banco ou dos arquivos.
- Os dados do servidor de e-mail de teste e os certificados do proxy.
- Backup do próprio servidor (sistema operacional, Docker, DNS).
- Os comandos de restauração foram executados num banco e num volume descartáveis, mas não no seu servidor. Teste-os antes de depender deles.

## 6. Cópia diária automática (GitHub Actions)

Esta seção vale para quem hospeda o banco num serviço gerenciado (por exemplo, o Neon) e quer uma cópia diária sem manter um servidor. O fluxo `.github/workflows/copia-diaria.yml` copia o banco, cifra o arquivo, guarda num armazenamento privado e prova que a cópia restaura. Ele **vem desligado**: nada roda até você cadastrar os segredos abaixo.

### O que o fluxo faz, todo dia às 01:23 (horário de Brasília)

1. Confere se todos os segredos obrigatórios existem. Se faltar algum, a execução agendada termina sem erro, com um aviso "Cópia desligada". Uma execução manual, nesse caso, falha e lista os nomes que faltam.
2. Faz a cópia do banco **só lendo**. O fluxo não escreve nada no banco.
3. Cifra o arquivo com a sua chave pública (age).
4. Envia o arquivo cifrado ao seu armazenamento privado e confere o tamanho lá.
5. Restaura a cópia num banco descartável e confere: o registro de migrations tem pelo menos as versões que o banco de produção tinha, e as tabelas `tenant`, `app_user` e `auditoria` têm linhas.
6. Apaga do armazenamento as cópias com mais de 15 dias. Sempre ficam as 3 mais recentes.

O arquivo **nunca** fica no GitHub. Este repositório é público, e qualquer pessoa com conta no GitHub consegue baixar o artefato de uma execução. Por isso o fluxo não usa artefato. O registro da execução também é público, então ele não mostra segredo, endereço nem número de linhas.

### Segredos que você precisa cadastrar

Cadastre em **Settings, Secrets and variables, Actions, New repository secret**. Os nomes têm que ser exatamente estes.

| Nome | Obrigatório | De onde vem o valor |
|---|---|---|
| `COPIA_BANCO_URL` | Sim | O endereço de conexão **direta** do banco de produção (sem `-pooler` no nome do servidor), no painel do provedor do banco. O ideal é criar um usuário só de leitura para a cópia (papel com `pg_read_all_data`) e usar o endereço dele. |
| `COPIA_AGE_RECIPIENT` | Sim | A chave **pública** do age (começa com `age1`). Você a cria no seu computador com `age-keygen -o chave-privada.txt`; a chave pública aparece na tela. |
| `COPIA_S3_ENDPOINT` | Sim | O endereço do armazenamento de objetos, no painel do provedor (no Cloudflare R2: `https://<conta>.r2.cloudflarestorage.com`). |
| `COPIA_S3_BUCKET` | Sim | O nome do "bucket" (pasta raiz) privado que você criou para as cópias. |
| `COPIA_S3_ACCESS_KEY_ID` | Sim | O identificador da chave de acesso ao bucket, criada no painel do provedor. |
| `COPIA_S3_SECRET_ACCESS_KEY` | Sim | A senha dessa chave de acesso. O provedor só a mostra uma vez. |
| `COPIA_AGE_IDENTITY` | Não | A chave **privada** do age (o conteúdo de `chave-privada.txt`). Só cadastre se aceitar guardá-la no GitHub. Com ela, o fluxo também reabre o arquivo cifrado e confere que é igual ao original. Sem ela, o teste de restauração usa o arquivo antes de cifrar. |

Guarde a chave privada do age (`chave-privada.txt`) **fora** do GitHub e em mais de um lugar. Sem ela, nenhuma cópia abre. Quem tem o bucket e a chave privada tem o banco inteiro.

A chave de acesso do bucket precisa poder gravar, ler e listar. Para a retenção automática ela também precisa poder apagar. Se você prefere uma chave sem permissão de apagar, crie no bucket uma regra de expiração de 15 dias para o prefixo `copias-diarias/` (no Cloudflare: bucket, Settings, Object lifecycle rules). O fluxo avisa quando não consegue apagar, e não falha por isso.

### Como ligar

1. Cadastre os segredos obrigatórios.
2. Abra **Actions, Cópia diária do banco, Run workflow** e rode uma vez à mão.
3. Confira que o resultado ficou verde e que o arquivo `estrata-copia-AAAAMMDD-HHMMSS.dump.age` apareceu no bucket, na pasta `copias-diarias/`.
4. A partir daí a execução agendada roda sozinha todo dia.

Para desligar de novo, apague o segredo `COPIA_BANCO_URL`. As execuções agendadas voltam a terminar com o aviso "Cópia desligada".

Atenção: o GitHub desativa as execuções agendadas de um repositório público depois de 60 dias sem nenhuma atividade (commit, por exemplo). Se isso acontecer, o fluxo para em silêncio. Reative em **Actions, Cópia diária do banco, Enable workflow**. Confira de vez em quando se existe uma cópia de hoje ou de ontem no bucket.

### Como rodar à mão

**Actions, Cópia diária do banco, Run workflow**. O campo "Motivo" é opcional.

### Como restaurar uma cópia do bucket

Você precisa do arquivo `.dump.age` e da chave privada do age (`chave-privada.txt`). Precisa também do `age` e do cliente do Postgres 17 (`pg_restore`, `psql`) no seu computador.

1. Baixe o arquivo do bucket (pelo painel do provedor ou com `aws s3 cp`).
2. Abra o arquivo cifrado:

   ```bash
   age -d -i chave-privada.txt -o copia.dump estrata-copia-20261215-042300.dump.age
   ```

3. Crie um banco **novo e vazio**, com PostGIS, no servidor de destino:

   ```bash
   psql "postgresql://usuario:senha@servidor:5432/postgres" -c "create database estrata"
   psql "postgresql://usuario:senha@servidor:5432/estrata" -c "create extension if not exists postgis"
   ```

4. Se o servidor de destino não tiver os papéis que a cópia cita (o Postgres avisa `role "..." does not exist`), crie-os sem login e restaure de novo num banco vazio:

   ```bash
   psql "postgresql://usuario:senha@servidor:5432/postgres" -c 'create role "nome_do_papel" nologin'
   ```

5. Restaure:

   ```bash
   pg_restore --no-owner -d "postgresql://usuario:senha@servidor:5432/estrata" copia.dump
   ```

6. Para o fluxo conferir sozinho (restaura num banco temporário, confere e apaga), use o mesmo script do fluxo contra um servidor **descartável**, nunca o de produção:

   ```bash
   bash db/tools/copia-conferir.sh copia.dump postgresql://postgres:senha@servidor-de-teste:5432
   ```

7. Ligue o aplicativo ao banco restaurado e confira `/api/health`. Os arquivos enviados pelos usuários precisam ser restaurados à parte (veja abaixo).

### O que a cópia automática não cobre

- **Arquivos enviados pelos usuários** (fotos, anexos, relatórios). Eles ficam no armazenamento de objetos do aplicativo, fora do banco. A cópia guarda só o caminho deles. Faça a cópia desse armazenamento pelos recursos do provedor (versionamento ou replicação do bucket).
- **Segredos do aplicativo**: `CONTA_EMAIL_PEPPER` e `BETTER_AUTH_SECRET` não estão no banco. Guarde-os à parte (seção 1).
- Restauração a um ponto no tempo (PITR). A cópia é uma foto por dia: o que mudou depois dela se perde.
- O banco de teste de restauração prova que a cópia abre e tem dados nas tabelas-chave. Ele não roda a suíte de acesso entre clientes nem abre o aplicativo.
- Papéis (usuários) do banco de produção: a cópia leva as permissões, mas o servidor de destino precisa ter os papéis (passo 4 acima).
