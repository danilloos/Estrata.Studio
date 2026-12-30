# Backup e restauração

Este guia vale para a pilha de servidor próprio (`deploy/servidor-proprio/`). Quem usa serviços gerenciados faz o backup do banco e do bucket pelos recursos do provedor e guarda por conta própria o que está na seção 1, itens 3 e 4.

Os comandos abaixo rodam em `deploy/servidor-proprio/`. Eles usam o nome de projeto padrão `estrata` (variável `PROJETO`) e o banco `estrata` (variável `POSTGRES_DB`).

Se você mudou o `PROJETO` ou o `POSTGRES_DB` no `.env`, troque os nomes nos comandos. **Confira com atenção:** com o nome do volume errado, o `docker run -v` não dá erro. Ele cria um volume vazio, e a cópia sai vazia sem aviso. Para ver os nomes certos, rode `docker volume ls` e procure `<projeto>_arquivos`. Os comandos abaixo usam a variável de shell `PROJETO`. Defina-a antes, no mesmo terminal:

```bash
export PROJETO=estrata
```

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

**Avisos sobre a cópia manual (seção 2):**

- Ela **não é cifrada**. O dump, o pacote de arquivos e a cópia do `.env` ficam em claro. Quem lê a pasta `backup/` lê tudo, inclusive os segredos.
- A pasta `backup/` fica dentro do clone do repositório. O `.gitignore` a ignora, mas prefira uma pasta fora do clone.
- O `tar` roda dentro do contêiner, como `root`. Sem ajuste, o `.tgz` nasce do `root`, com modo `0644`: outros usuários o leem e você não o apaga sem `sudo`. Os comandos abaixo corrigem o dono e o modo.
- Para cópia cifrada e agendada, use o script da seção 5. Ele não leva o `.env`.

## 2. Como fazer o backup

Faça com o aplicativo e o armazenamento de arquivos parados por alguns minutos, para o banco e os arquivos ficarem coerentes entre si. No ensaio, a cópia manual levou de 29 s a 52 s numa instalação pequena.

```bash
cd deploy/servidor-proprio
umask 077
mkdir -p backup
carimbo=$(date +%Y%m%d-%H%M)

docker compose stop app

# 1. Banco: formato personalizado do pg_dump, comprimido.
docker compose exec -T db sh -c 'pg_dump -U postgres -Fc -d "$POSTGRES_DB"' > "backup/banco-$carimbo.dump"

# 2. Arquivos: cópia do volume, com o armazenamento parado.
docker compose stop arquivos
docker run --rm -v "${PROJETO}_arquivos":/data:ro -v "$PWD/backup":/backup alpine \
  sh -c "tar czf /backup/arquivos-$carimbo.tgz -C /data . && chown $(id -u):$(id -g) /backup/arquivos-$carimbo.tgz && chmod 600 /backup/arquivos-$carimbo.tgz"
docker compose start arquivos

# 3. Segredos: cópia do .env (leve para fora do servidor).
cp -p .env "backup/env-$carimbo"
chmod 600 "backup/env-$carimbo"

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
   docker run --rm -v "${PROJETO}_arquivos":/data -v "$PWD/backup":/backup:ro \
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
docker volume rm "${PROJETO}_arquivos"
docker compose up --no-start arquivos
docker run --rm -v "${PROJETO}_arquivos":/data -v "$PWD/backup":/backup:ro \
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

Listar o pacote não prova que a foto abre. Para provar mais, extraia o pacote num volume descartável e conte os arquivos:

```bash
docker volume create teste_arquivos
docker run --rm -v teste_arquivos:/data -v "$PWD/backup":/backup:ro \
  alpine tar xzf /backup/arquivos-20261201-0300.tgz -C /data
docker run --rm -v teste_arquivos:/data:ro alpine sh -c 'find /data -type f | wc -l'
tar tzf backup/arquivos-20261201-0300.tgz | grep -vc '/$'
docker volume rm teste_arquivos
```

Os dois números devem ser iguais. Para o teste completo, restaure o pacote num servidor de ensaio e abra uma foto antiga pela tela.

No ensaio do projeto, o teste completo foi feito assim, com uma cópia cifrada: o pacote foi aberto num volume novo; um armazenamento de arquivos temporário (a mesma imagem do serviço `arquivos`, sem rede e sem porta publicada) foi iniciado sobre esse volume; uma foto antiga foi baixada pela interface S3 com assinatura; e o SHA-256 da foto baixada ficou igual ao da foto na pilha viva. Esses comandos dependem das chaves e do nome do bucket da sua instalação e **não estão escritos passo a passo neste guia**. Peça a quem opera a pilha para repetir o teste na primeira vez.

## 5. Cópia diária cifrada (servidor próprio)

O script `deploy/servidor-proprio/scripts/backup.sh` faz a cópia do banco e dos arquivos, cifra cada uma com `age` (o mesmo programa da seção 6) e apaga as cópias antigas. Ele:

- **cifra na saída**: o dump e o pacote de arquivos vão direto para o `age`, sem arquivo em claro no disco;
- **não leva o `.env`**: guarde-o à parte (seção 1);
- grava os arquivos com **modo 600** e com o dono de quem rodou o script;
- **para o aplicativo e o armazenamento** durante a cópia (de dezenas de segundos a poucos minutos) e os **religa no fim**, mesmo se a cópia falhar;
- apaga as cópias com mais de `BACKUP_DIAS` dias (padrão 7), só entre os nomes que ele mesmo cria.

### Preparar

1. Instale o `age` no servidor. Escolha uma das duas formas.

   **Forma 1: pacote da distribuição** (Debian e Ubuntu; precisa de administrador). É a forma preferida: a distribuição assina o pacote. No Ubuntu 24.04 o pacote `age` existe (versão 1.1.1 na época da escrita).

   ```bash
   sudo apt-get install -y age
   ```

   **Forma 2: binário oficial** (servidor sem administrador, ou sistema sem o pacote). O projeto `age` publica o binário pronto em `https://github.com/FiloSottile/age/releases`. O pacote `age-vX.Y.Z-linux-amd64.tar.gz` (troque `amd64` por `arm64` se for o caso) contém a pasta `age/` com os programas `age` e `age-keygen`. Em 2026-12-16, a versão 1.4.0 trazia esse conteúdo.

   ```bash
   mkdir -p "$HOME/bin/age" && tar xzf age-v1.4.0-linux-amd64.tar.gz -C "$HOME/bin" && "$HOME/bin/age/age" --version
   ```

   Depois ponha `$HOME/bin/age` no `PATH` do usuário que roda a cópia, **e na linha do `cron`** (veja "Agendar"). O `cron` não lê o `PATH` do seu terminal.

   Verificação do binário: baixe só da página oficial acima, pelo navegador ou pelo `curl` com `https`. A página de cada versão traz, ao lado do pacote, um arquivo `.proof` (prova de transparência Sigsum). Este guia **não verificou** esse arquivo. Peça à TI que siga as instruções do projeto `age` para ele, ou que compare o `sha256sum` do pacote com o de um segundo download, feito de outro computador. Se a política da empresa exige pacote assinado, use a forma 1.

2. Gere o par de chaves **num computador seguro** (não precisa ser o servidor):

   ```bash
   age-keygen -o chave-copia.txt
   ```

   A linha `Public key: age1...` é a chave **pública**. Só ela vai para o servidor. O arquivo `chave-copia.txt` é a chave **privada**: guarde-a em dois lugares, fora do servidor. Sem ela nenhuma cópia abre.

3. Crie a pasta das cópias, fora do clone do repositório, só para o usuário que roda a cópia:

   ```bash
   mkdir -p /srv/copias-estrata && chmod 700 /srv/copias-estrata
   ```

   Rode o script com o **mesmo usuário** que usa o `docker` (quem está no grupo `docker`). Não use `sudo`: a pasta e os arquivos ficam desse usuário.

4. Rode uma vez, à mão, para ver funcionar:

   ```bash
   BACKUP_AGE_RECIPIENT=age1... BACKUP_DESTINO=/srv/copias-estrata deploy/servidor-proprio/scripts/backup.sh
   ```

   Saída esperada: `backup: ok AAAAMMDD-HHMM em /srv/copias-estrata`. Em `/srv/copias-estrata` aparecem `banco-AAAAMMDD-HHMM.dump.age` e `arquivos-AAAAMMDD-HHMM.tgz.age`.

   Se o `PROJETO` do `.env` não é `estrata`, o script lê o nome do `.env`. Você também pode passá-lo: `PROJETO=meu-projeto`.

### Agendar

Abra o agendador do usuário (`crontab -e`) e acrescente uma linha. Exemplo: todo dia às 02:30, com registro em arquivo:

```cron
30 2 * * * PATH=/usr/local/bin:/usr/bin:/bin:/home/usuario/bin/age BACKUP_AGE_RECIPIENT=age1... BACKUP_DESTINO=/srv/copias-estrata /caminho/do/clone/deploy/servidor-proprio/scripts/backup.sh >> /srv/copias-estrata/backup.log 2>&1
```

A linha tem cinco partes:

- `PATH=...`: o `cron` tem um `PATH` curto. A linha precisa incluir a pasta do `docker` e a pasta do `age`. Se instalou o `age` pelo pacote, `/usr/bin` já basta e você pode tirar o último trecho. Troque `/home/usuario/bin/age` pela pasta real do binário (forma 2 do passo 1).
- `BACKUP_AGE_RECIPIENT=age1...`: troque pela sua chave **pública**.
- `BACKUP_DESTINO=...`: a pasta das cópias.
- `/caminho/do/clone/...`: troque pelo caminho real do script.
- `>> .../backup.log 2>&1`: **o script não grava log por conta própria.** Ele escreve só na tela. Sem este redirecionamento, a mensagem de erro se perde. É também a única forma de ver o aviso "age não encontrado".

Depois do primeiro dia, confira duas coisas. A última linha de `backup.log` deve ser `backup: ok AAAAMMDD-HHMM em /srv/copias-estrata`. Os arquivos da pasta devem ter a data de hoje. O ensaio rodou o script à mão, não pelo `cron`: a primeira execução pelo `cron` é o teste do `PATH`.

Tempo de parada: no ensaio, com uma instalação pequena (banco de 1,6 MB e arquivos de 192 KB), o script levou de 26 s a 52 s, e o aplicativo e o armazenamento ficaram parados todo esse tempo. Numa instalação com muitas fotos o tempo cresce. Meça o seu e escolha uma hora sem uso.

### Cifrar o `.env`

O `.env` não entra no script. Para guardá-lo cifrado com a mesma chave pública:

```bash
age -r age1... -o env-$(date +%Y%m%d).age deploy/servidor-proprio/.env
chmod 600 env-*.age
```

### Conferir a restauração

Faça este teste depois da primeira cópia e depois de cada mudança grande. Ele precisa da chave privada. Rode no computador onde ela está, com a cópia trazida do servidor.

1. Abra o dump cifrado:

   ```bash
   age -d -i chave-copia.txt -o banco.dump banco-20261201-0230.dump.age
   ```

2. Siga a seção 4 (teste de banco, num banco temporário) trocando `backup/banco-20261201-0300.dump` por `banco.dump`.

3. Abra o pacote de arquivos e siga a seção 4 (teste de arquivos):

   ```bash
   age -d -i chave-copia.txt -o arquivos.tgz arquivos-20261201-0230.tgz.age
   ```

4. Apague os arquivos abertos (`banco.dump`, `arquivos.tgz`) do computador quando acabar. Eles estão em claro.

### Avisos

- A cópia fica no **mesmo servidor** até alguém levá-la para fora. Copie a pasta `/srv/copias-estrata` para outra máquina ou outro disco todo dia (por exemplo, com `rsync` ou `rclone`). Como os arquivos já estão cifrados, o destino pode ser menos protegido. Esse envio não vem pronto.
- Não confunda com a seção 6: a seção 6 serve a quem usa banco gerenciado.
- Este script não cobre: o `.env` (veja acima), os certificados do proxy e as mensagens do servidor de e-mail de teste.

## 5.1. O que este guia não cobre

- Cópia para fora do servidor e rotação das chaves do `age`: ficam com quem opera. Para o banco em serviço gerenciado, veja a seção 6.
- Restauração a um ponto no tempo (PITR) e replicação do banco ou dos arquivos.
- **As mensagens do servidor de e-mail de teste (perfil `correio`).** Ele não tem volume: toda vez que a pilha reinicia (inclusive no reinício da máquina), as mensagens somem, e com elas os links de convite que ainda não foram usados. Em produção, use um servidor SMTP de verdade. Depois de um reinício, gere de novo os convites que ainda não foram usados.
- Os certificados do proxy.
- Backup do próprio servidor (sistema operacional, Docker, DNS).
- Os comandos de restauração foram executados num banco e num volume descartáveis, mas não no seu servidor. Teste-os antes de depender deles.

## 6. Cópia diária automática (GitHub Actions)

Esta seção vale para quem hospeda o banco num serviço gerenciado (por exemplo, o Neon) e quer uma cópia diária sem manter um servidor. O fluxo `.github/workflows/copia-diaria.yml` copia o banco, cifra o arquivo, guarda num armazenamento privado e prova que a cópia restaura. Ele **vem desligado**: nada roda até você cadastrar os segredos abaixo.

### O que o fluxo faz, todo dia por volta de 01:23 (horário de Brasília)

O GitHub pode atrasar o disparo agendado em algumas horas.

1. Confere se todos os segredos obrigatórios existem. Se faltar algum, a execução agendada termina sem erro, com o aviso "Cópia desligada". Uma execução manual, nesse caso, falha e lista os nomes que faltam.
2. Faz a cópia do banco **só lendo**. O fluxo não escreve nada no banco.
3. Cifra o arquivo com a sua chave pública (age).
4. Envia o arquivo cifrado ao seu armazenamento privado, na pasta própria `estrata/db-backups/`, e confere o tamanho lá. A pasta da cópia antiga (`db-backups/`) **nunca é lida nem apagada** por este fluxo.
5. Restaura a cópia num banco descartável e confere: o registro de migrations tem pelo menos as versões que o banco de produção tinha, e as tabelas `tenant`, `app_user` e `auditoria` têm linhas.
6. Apaga da pasta `estrata/db-backups/` as cópias com mais de 15 dias. Sempre ficam as 3 mais recentes.
7. **Avisa por ocorrência (issue)** neste repositório. Se qualquer parte falhar (inclusive o teste de restauração), abre uma ocorrência chamada "Cópia de segurança diária falhou" (ou comenta nela, se já estiver aberta). Quando a cópia volta a dar certo, comenta "voltou ao normal" e fecha. Execução agendada "pulada" por falta de segredos não abre ocorrência. Uma execução manual que falhe por falta de segredos abre. A ocorrência é pública: traz só a data, o nome do passo que falhou e o link da execução, nunca dado do banco nem trecho do registro. Ative as notificações do repositório (Watch, Custom, Issues) para receber o e-mail do GitHub quando ela abrir.

O arquivo **nunca** fica no GitHub. Este repositório é público, e qualquer pessoa com conta no GitHub consegue baixar o artefato de uma execução. Por isso o fluxo não usa artefato. O registro da execução também é público, então ele não mostra segredo, endereço nem número de linhas.

### Segredos que você precisa cadastrar

Cadastre em **Settings, Secrets and variables, Actions, New repository secret**. Os nomes têm que ser exatamente estes. O armazenamento é o **mesmo** (Cloudflare R2, mesma conta) da cópia atual; só os **nomes** dos segredos mudam.

| Nome novo | Obrigatório | Valor | De onde copiar |
|---|---|---|---|
| `COPIA_S3_ENDPOINT` | Sim | O mesmo endereço do armazenamento atual | No repositório antigo ele se chama `BACKUP_S3_ENDPOINT`. O GitHub não deixa ler o valor de um segredo: copie do painel do Cloudflare (R2, Overview, "S3 API", o endereço que termina em `r2.cloudflarestorage.com`) ou do seu cofre de senhas. |
| `COPIA_S3_BUCKET` | Sim | O mesmo bucket atual | Antigo: `BACKUP_S3_BUCKET`. Painel do Cloudflare, R2, lista de buckets. |
| `COPIA_S3_ACCESS_KEY_ID` | Sim | O mesmo identificador de chave atual | Antigo: `BACKUP_S3_ACCESS_KEY_ID`. Cofre de senhas, ou crie outra chave no Cloudflare (R2, Manage API Tokens). |
| `COPIA_S3_SECRET_ACCESS_KEY` | Sim | A mesma senha de chave atual | Antigo: `BACKUP_S3_SECRET_ACCESS_KEY`. O Cloudflare só a mostra uma vez, na criação. Se você não a guardou, crie outra chave (e use o par novo nos dois nomes). |
| `COPIA_BANCO_URL` | Sim | O endereço de conexão **direta** de um usuário **só de leitura** do banco de produção | Painel do provedor do banco (veja o passo 2 abaixo). |
| `COPIA_AGE_RECIPIENT` | Sim | A chave **pública** do age (começa com `age1`) | Veja "Chave de cifra" abaixo. |
| `COPIA_AGE_IDENTITY` | Não | A chave **privada** do age | Só se aceitar guardá-la no GitHub. Veja abaixo. |

### Chave de cifra: duas opções

- **Opção 1: reaproveitar o par atual** (o da cópia antiga, que você já guarda). A chave pública é a mesma já cadastrada em `BACKUP_AGE_RECIPIENT`; cole-a em `COPIA_AGE_RECIPIENT`. Vantagem: uma chave só para tudo e nenhuma guarda nova. Risco: se essa chave privada vazar, vazam as cópias antigas **e** as novas; e se for perdida, perdem-se as duas.
- **Opção 2: gerar um par novo** só para o Estrata (`age-keygen -o chave-estrata.txt`; a linha `Public key: age1...` é a pública). Vantagem: uma chave comprometida não expõe a outra cópia. Risco: é mais uma chave privada para guardar em dois lugares; se você a perder, nenhuma cópia nova abre.

Nas duas opções: guarde a chave privada **fora** do GitHub e em mais de um lugar. Sem ela, nenhuma cópia abre. Quem tem o bucket e a chave privada tem o banco inteiro.

### Passo a passo para ligar

1. **Armazenamento**: abra o painel do Cloudflare, R2, e anote o endereço (`COPIA_S3_ENDPOINT`), o nome do bucket (`COPIA_S3_BUCKET`) e o par de chaves de acesso (`COPIA_S3_ACCESS_KEY_ID` e `COPIA_S3_SECRET_ACCESS_KEY`) que a cópia atual já usa. Não crie bucket novo: o fluxo grava dentro do mesmo bucket, na pasta `estrata/db-backups/`, que se cria sozinha.
2. **Banco**: no painel do provedor do banco, crie um usuário só de leitura **pelo editor de SQL**: `create role copia_leitura nologin bypassrls password 'senha provisória';` e `grant pg_read_all_data to copia_leitura;`. No Neon, abra Roles, use Reset password só nesse usuário e depois execute `alter role copia_leitura login;`. Não crie pelo botão do painel do Neon: o papel nasce com `neon_superuser` e pode escrever. Sem `bypassrls`, o `pg_dump` falha por causa das políticas de acesso por linha. Pegue o endereço de conexão **direta** desse usuário (sem `-pooler` no nome do servidor). Ele é o valor de `COPIA_BANCO_URL`.
3. **Chave de cifra**: escolha a opção 1 ou 2 acima e pegue a chave pública.
4. **Cadastre** os segredos obrigatórios no repositório novo (Settings, Secrets and variables, Actions).
5. Abra **Actions, Cópia diária do banco, Run workflow** e rode uma vez à mão (veja "O ensaio" abaixo).
6. Confira que o resultado ficou verde e que o arquivo `estrata-copia-AAAAMMDD-HHMMSS.dump.age` apareceu no bucket, em `estrata/db-backups/AAAA/MM/`. O arquivo da cópia antiga, em `db-backups/`, não deve ter mudado.
7. A partir daí a execução agendada roda sozinha todo dia.

A chave de acesso do bucket precisa poder gravar, ler e listar. Para a retenção automática ela também precisa poder apagar. Se você prefere uma chave sem permissão de apagar, crie no bucket uma regra de expiração de 15 dias para o prefixo `estrata/db-backups/` (no Cloudflare: bucket, Settings, Object lifecycle rules). O fluxo avisa quando não consegue apagar, e não falha por isso. A regra de expiração da cópia antiga (prefixo `db-backups/`) é um assunto à parte: este fluxo não mexe nela.

Para desligar de novo, apague o segredo `COPIA_BANCO_URL`. As execuções agendadas voltam a terminar com o aviso "Cópia desligada".

Atenção: o GitHub desativa as execuções agendadas de um repositório público depois de 60 dias sem nenhuma atividade (commit, por exemplo). Se isso acontecer, o fluxo para em silêncio e nenhuma ocorrência é aberta. Reative em **Actions, Cópia diária do banco, Enable workflow**. Confira de vez em quando se existe uma cópia de hoje ou de ontem no bucket.

### O ensaio (primeira execução manual) e o que cada falha significa

A primeira execução manual é um ensaio. Veja o que acontece e o que fazer:

1. **Verde**, e o arquivo no bucket: tudo certo. A ocorrência de falha, se existir, é fechada sozinha.
2. **Falha no primeiro passo, "Faltam segredos para a cópia: ..."**: algum segredo obrigatório não foi cadastrado ou o nome está escrito diferente. Compare os nomes da lista com a tabela acima.
3. **Falha em "Conferir o endereço do banco"**: o valor de `COPIA_BANCO_URL` não começa com `postgresql://` ou é o endereço de pooler. Cole o endereço completo e direto.
4. **Falha em "Dump do banco (somente leitura)"** com mensagem de conexão recusada, tempo esgotado ou senha: o banco não aceitou a conexão. Confira usuário, senha e se o provedor permite conexões de fora (o GitHub usa endereços variáveis; a lista de IPs permitidos, se houver, precisa estar aberta).
5. **Falha em "Dump do banco" por permissão negada**: o usuário só de leitura não lê todas as tabelas. Dê a ele `pg_read_all_data`; se a mensagem citar "row-level security", falta `bypassrls` (passo 2).
6. **Falha em "Enviar o arquivo cifrado"**: endereço, bucket ou chave do armazenamento errados, ou a chave não tem permissão de gravar.
7. **Falha em "Testar a restauração num banco descartável"** com erros de extensão ou de papel do provedor: a restauração no banco de teste reprova por algo que só existe no provedor (por exemplo uma extensão exclusiva dele). O erro aparece no registro da execução; **leia-o antes de qualquer ajuste**. Se for um erro esperado e inofensivo, a pessoa que mantém o fluxo acrescenta a variável `COPIA_ERROS_ACEITOS` (uma expressão com o texto do erro) no passo do teste, só para aquele erro. Nunca ligue essa variável às cegas: ela esconde erro. Enquanto ela não existir, qualquer erro reprova, de propósito. Um erro de restauração de dados (linhas, tabelas) nunca deve ser aceito.
8. **Falha em "Retenção"**: vira só um aviso amarelo (a chave não apaga). Crie a regra de expiração no bucket.

Se o ensaio falhar, uma ocorrência "Cópia de segurança diária falhou" abre neste repositório, com o passo que falhou.

### Como rodar à mão

**Actions, Cópia diária do banco, Run workflow**. O campo "Motivo" é opcional.

### Como restaurar uma cópia do bucket

Você precisa do arquivo `.dump.age` e da chave privada do age. Precisa também do `age` e do cliente do Postgres 17 (`pg_restore`, `psql`) no seu computador.

1. Baixe o arquivo do bucket (pelo painel do provedor ou com `aws s3 cp`), da pasta `estrata/db-backups/`.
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

- **Arquivos enviados pelos usuários** (fotos, anexos, relatórios). Eles ficam no armazenamento de objetos do aplicativo, fora do banco. A cópia guarda só o caminho deles. A seção 7 traz a cópia diária deles.
- **Segredos do aplicativo**: `CONTA_EMAIL_PEPPER` e `BETTER_AUTH_SECRET` não estão no banco. Guarde-os à parte (seção 1).
- Restauração a um ponto no tempo (PITR). A cópia é uma foto por dia: o que mudou depois dela se perde.
- O banco de teste de restauração prova que a cópia abre e tem dados nas tabelas-chave. Ele não roda a suíte de acesso entre clientes nem abre o aplicativo.
- Papéis (usuários) do banco de produção: a cópia leva as permissões, mas o servidor de destino precisa ter os papéis (passo 4 acima).

## 7. Cópia diária das fotos e anexos (armazenamento gerenciado)

Esta seção vale para quem guarda os arquivos num armazenamento gerenciado compatível com S3 (por exemplo, o Cloudflare R2) e tem um servidor próprio com espaço. Quem usa a pilha de servidor próprio já tem os arquivos na seção 5.

O script `db/tools/copia-arquivos.sh` roda uma vez por dia nesse servidor. Ele **só lê** o armazenamento e:

- cifra o conteúdo e o nome de cada arquivo antes de gravar;
- copia só o que mudou;
- guarda por 14 dias o que foi apagado ou trocado na origem, e depois apaga. Com o dia de espera até a cópia, nenhum arquivo apagado passa dos 15 dias que os Termos prometem;
- recusa a cópia se a origem está vazia ou tem menos da metade dos arquivos da cópia. Isso protege contra bucket errado e apagamento em massa;
- confere o tamanho de todos os arquivos e compara 20 deles, por sorteio, byte a byte;
- não mostra nome de arquivo nem de cliente.

### O que ela não cobre

- Arquivos de cliente que guarda as fotos no próprio SharePoint (`STORAGE_SHAREPOINT_TENANTS`). A cópia desses é do cliente.
- A pasta `estrata/db-backups/`, que é a cópia do banco (seção 6).

### Preparar

1. Instale o `rclone` (versão 1.60 ou mais nova): `sudo apt-get install -y rclone`.
2. No painel do armazenamento, crie uma chave **só de leitura**, limitada ao bucket do aplicativo. No Cloudflare: R2, Manage API Tokens, permissão "Object Read only", só esse bucket.
3. Crie a pasta da cópia. **Ela não pode estar em pasta compartilhada nem dentro de outra cópia de segurança do servidor**: uma cópia da cópia guardaria os arquivos por mais de 15 dias.

   ```bash
   mkdir -p /srv/copias/arquivos && chmod 700 /srv/copias/arquivos
   ```

4. Crie a configuração, com modo 600, em outro disco se for possível. O comando pergunta os valores, então nenhuma chave fica no histórico do terminal:

   ```bash
   umask 077
   mkdir -p "$HOME/.config/copia-arquivos"
   export RCLONE_CONFIG="$HOME/.config/copia-arquivos/rclone.conf"
   rclone config
   ```

   Crie dois remotos:

   | Nome | Tipo | Respostas |
   |---|---|---|
   | `origem` | `s3` | provedor (`Cloudflare`), a chave só de leitura, o endereço S3. Deixe o resto no padrão. |
   | `cofre` | `crypt` | remoto: `/srv/copias/arquivos`; nomes de arquivo e de pasta: cifrados (padrão); senha: deixe o rclone gerar uma de 256 bits; segunda senha: em branco. |

5. **Guarde a senha do `cofre` no seu gerenciador de senhas.** Sem ela, a cópia não abre.
6. Rode uma vez à mão, com o nome do seu bucket:

   ```bash
   COPIA_ARQUIVOS_ORIGEM=origem:nome-do-bucket COPIA_ARQUIVOS_DESTINO=cofre: db/tools/copia-arquivos.sh
   ```

   A última linha começa com `copia-arquivos: ok`.

### Agendar

```cron
40 3 * * * PATH=/usr/local/bin:/usr/bin:/bin RCLONE_CONFIG=/home/usuario/.config/copia-arquivos/rclone.conf COPIA_ARQUIVOS_ORIGEM=origem:nome-do-bucket COPIA_ARQUIVOS_DESTINO=cofre: COPIA_ARQUIVOS_REPO=dono/repositorio /caminho/do/clone/db/tools/copia-arquivos.sh >> /home/usuario/.config/copia-arquivos/copia.log 2>&1
```

`COPIA_ARQUIVOS_REPO` é opcional e precisa do `gh` com acesso ao repositório. Com ela, a cópia grava a data na variável `COPIA_ARQUIVOS_ULTIMA` quando termina bem. O fluxo "Vigia das rotinas" confere essa data todo dia e abre uma ocorrência se passarem 36 horas. Assim o aviso chega também quando o servidor está desligado.

### Quando a cópia falha

| Mensagem | O que fazer |
|---|---|
| `a origem tem menos da metade dos arquivos da cópia` | Confira o nome do bucket e se alguém apagou arquivos. Se a queda é esperada, rode uma vez à mão com `--aceitar-queda`. |
| `a origem está vazia` | Confira o nome do bucket e a chave. |
| `falhou: listar a origem` | A chave venceu ou o endereço está errado. |
| `falhou: copiar` | Falta espaço no disco ou a rede caiu. A próxima execução continua de onde parou. |
| `falhou: conferir a amostra` | Um arquivo da cópia não abre ou está diferente. Rode de novo; se repetir, trate o disco como suspeito. |

### Restaurar

Os comandos usam a mesma configuração. Um arquivo, para uma pasta local:

```bash
export RCLONE_CONFIG="$HOME/.config/copia-arquivos/rclone.conf"
rclone lsf -R cofre:atual/campo-fotos | head
rclone copy "cofre:atual/campo-fotos/caminho/da/foto.jpg" /tmp/restaurado
```

Arquivo apagado há menos de 15 dias: procure em `cofre:anteriores/`, na pasta com a data da cópia seguinte ao apagamento.

Tudo, para um bucket novo: crie no `rclone config` um terceiro remoto, com uma chave que possa gravar, e rode `rclone copy cofre:atual novo:nome-do-bucket`. Depois aponte o aplicativo para o bucket novo e abra uma foto antiga pela tela. Apague esse remoto da configuração ao terminar.
