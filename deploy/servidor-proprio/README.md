# PaviTrack.Studio em servidor próprio

Tudo num servidor da empresa, sem conta em fornecedor: banco, login, API de dados, arquivos, e-mail e proxy com TLS. O guia completo, com requisitos, domínio real, problemas comuns e como saber que deu certo, está em [`docs/instalacao.md`](../../docs/instalacao.md) (caminho A). Atualização e rotação de segredos: [`docs/atualizacao.md`](../../docs/atualizacao.md). Backup e restauração: [`docs/backup.md`](../../docs/backup.md). Variáveis: [`docs/configuracao.md`](../../docs/configuracao.md). Esta página é a sequência curta da primeira execução.

## O que sobe

| Serviço | O que é | Porta publicada |
|---|---|---|
| `proxy` | Caddy 2.11.9, termina o TLS | 443 e 80 (as únicas) |
| `app` | aplicativo (imagem `app/Dockerfile.prod`) | nenhuma |
| `auth` | login (`auth/`, Better Auth) | nenhuma |
| `rest` | API de dados (PostgREST v16.8) | nenhuma |
| `db` | Postgres 17 + PostGIS | nenhuma |
| `arquivos` | SeaweedFS 4.57 com porta S3 | nenhuma (só pelo proxy, para links assinados) |
| `correio` | servidor de e-mail de teste (Mailpit), perfil opcional | só em 127.0.0.1 |
| `migrar`, `migrar_login`, `arquivos_init` | rodam uma vez e terminam | nenhuma |
| `ferramentas` | linha de comando (primeira empresa), perfil opcional | nenhuma |

Requisitos: Docker com o plugin Compose, 4 GB de memória livre, 15 GB de disco, e o repositório clonado. A lista completa do que a TI providencia: [`docs/requisitos-servidor.md`](../../docs/requisitos-servidor.md).

## Primeira execução, passo a passo

Todos os comandos rodam nesta pasta (`deploy/servidor-proprio/`).

1. Gere o arquivo `.env` com segredos aleatórios. Não edite segredos à mão.

   ```bash
   ./scripts/gerar-env.sh
   ```

   O endereço da primeira execução é `https://localhost`. Se a porta 443 estiver ocupada, use `--porta 8443` (o endereço vira `https://localhost:8443`).

2. Abra o `.env` e confira a seção "O que você precisa conferir": remetente dos e-mails, SMTP e os dados do operador (`INSTALACAO_*`). Os valores de exemplo servem para testar, mas os Termos de Serviço citam o operador: troque pelos da sua empresa antes de usar de verdade.

3. Suba tudo. O primeiro `up` constrói as imagens do aplicativo e do login (alguns minutos).

   ```bash
   docker compose --profile correio up -d --build
   ```

   O perfil `correio` sobe um servidor de e-mail de teste (as mensagens aparecem em `http://127.0.0.1:8025`). Em produção, deixe o perfil de fora e aponte `SMTP_HOST` para o servidor SMTP da empresa.

4. Espere ficar saudável (o `app` é o último):

   ```bash
   docker compose ps
   ```

5. Crie a primeira empresa e o primeiro administrador. O comando imprime um link de uso único, válido por 24 horas, para o administrador definir a senha.

   ```bash
   docker compose --profile ferramentas run --rm ferramentas \
     npm run instalacao:criar -- --empresa "Concessionária Exemplo" --slug concessionaria-exemplo \
     --concessao "Concessão Exemplo" --admin-nome "Ana Exemplo" --admin-email ana@exemplo.com.br
   ```

   O comando é idempotente. Detalhes e opções: [`docs/publicacao.md`](../../docs/publicacao.md#primeira-empresa-e-primeiro-administrador).

6. Abra o link impresso no navegador. No primeiro acesso a `https://localhost` o navegador avisa que o certificado não é confiável (é o certificado da autoridade local do Caddy): aceite o aviso. Defina a senha, aceite os termos e entre.

Para parar: `docker compose down` (os dados ficam nos volumes). Para apagar tudo, inclusive os dados: `docker compose down -v`.

## Rede local sem domínio

Servidor na rede da empresa, acessado de outros computadores, sem nome de DNS público: use nomes `.internal`, por exemplo `./scripts/gerar-env.sh --dominio app.exemplo.internal --arquivos arquivos.exemplo.internal --bind 192.0.2.10`. O gerador preenche `CA_EXTRA`. Cada computador precisa de uma linha no `hosts` e do certificado raiz do proxy instalado, e o firewall do servidor precisa liberar as portas 443 e 80. Passo a passo: [`docs/instalacao.md`](../../docs/instalacao.md), seção "Rede local sem domínio".

## Domínio real

1. Aponte o DNS de dois nomes para o servidor, por exemplo `app.empresa.com.br` e `arquivos.empresa.com.br`.
2. Deixe as portas 80 e 443 abertas para a internet (o Let's Encrypt precisa delas).
3. Gere o `.env` com os nomes: `./scripts/gerar-env.sh --dominio app.empresa.com.br --arquivos arquivos.empresa.com.br` (ou ajuste `APP_HOST`, `ARQUIVOS_HOST`, `APP_URL`, `ARQUIVOS_URL` e deixe `CA_EXTRA` vazio; vale só para domínio público).
4. `docker compose up -d --build`. O Caddy obtém e renova os certificados sozinho.

`APP_URL` é gravado no aplicativo na hora da construção: se mudar o endereço, reconstrua (`docker compose up -d --build app`).

## Arquivos desta pasta

| Arquivo | Para quê |
|---|---|
| `docker-compose.yml` | a pilha |
| `.env.exemplo` | modelo do `.env` (só nomes e valores de exemplo) |
| `scripts/gerar-env.sh` | gera o `.env` com segredos aleatórios |
| `scripts/backup.sh` | cópia diária cifrada com `age` (banco e arquivos, sem o `.env`); veja [`docs/backup.md`](../../docs/backup.md), seção 5 |
| `scripts/migrar.sh`, `scripts/papeis.sql` | migrations do produto e papéis do banco (rodam no serviço `migrar`) |
| `scripts/criar-bucket.sh` | cria o bucket de arquivos (serviço `arquivos_init`) |
| `Caddyfile` | proxy com TLS |
| `Dockerfile.ferramentas` | imagem da linha de comando (a imagem de produção não leva `scripts/`) |

O serviço de login fica em `auth/` na raiz do repositório.
