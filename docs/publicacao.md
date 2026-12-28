# Publicação

Índice dos documentos de instalação e operação, mais três assuntos que só esta página trata: notas de hospedagem, ensaio local da imagem de produção e o comando da primeira empresa.

## Onde está cada assunto

| Quero... | Documento |
|---|---|
| Instalar do zero, num servidor próprio ou com serviços gerenciados, até o primeiro login | [`instalacao.md`](instalacao.md) |
| Saber o que cada variável de ambiente faz, e o que acontece sem ela | [`configuracao.md`](configuracao.md) |
| Informar quem opera os dados (Termos e privacidade) | [`configuracao.md`](configuracao.md), seção 5 |
| Atualizar para uma versão nova, aplicar migrations, rotacionar segredos | [`atualizacao.md`](atualizacao.md) |
| Fazer e testar backup e restauração | [`backup.md`](backup.md) |
| Entender as migrations, a numeração e a suíte de acesso | [`banco.md`](banco.md) |
| Ver a sequência curta da pilha de servidor próprio | [`deploy/servidor-proprio/README.md`](../deploy/servidor-proprio/README.md) |

## Notas de hospedagem

- O serviço web é construído por `app/Dockerfile.prod` (saída `standalone`, usuário sem privilégio, porta de `PORT`). O arquivo [`render.yaml`](../render.yaml) descreve o mesmo serviço para a hospedagem Render e serve de exemplo para qualquer outra: um contêiner, verificação de saúde em `/api/health`.
- `NEXT_PUBLIC_*` só chega ao navegador se for definida **antes do build** da imagem (argumento `ARG`). A lista de quais são de construção e quais são de execução está em [`configuracao.md`](configuracao.md).
- A verificação do cabeçalho `Origin` nas rotas `/api` compara o host do `Origin` com o host por onde a requisição chegou (`x-forwarded-host`). Site de fora é recusado. Não há lista fixa de hosts a manter, mas o proxy da frente precisa repassar o cabeçalho `Host` ou `x-forwarded-host` corretamente.
- A hospedagem precisa terminar HTTPS: o cookie de sessão é `Secure`.

## Imagem montada no GitHub

O fluxo `.github/workflows/imagem-producao.yml` monta a imagem de produção no GitHub e a publica em `ghcr.io/<dono>/estrata-app`. A hospedagem só baixa e executa: não gasta minutos de montagem dela.

1. Cadastre a variável do repositório `IMAGEM_APP_URL` (Settings → Secrets and variables → Actions → Variables) com o endereço público da instalação, sem barra no fim. Sem ela o fluxo não roda.
2. Cada envio para a `main` que muda `app/` monta uma imagem nova. Também dá para disparar pela aba Actions.
3. Antes de publicar, o fluxo sobe a imagem e confere se `/api/versao` responde e se a chave do mapa e o endereço do rastreador de erros, dados só em execução, chegam à página de entrada.
4. Na hospedagem, aponte o serviço para `ghcr.io/<dono>/estrata-app:producao`. Para a Render há um modelo em [`deploy/render/imagem.yaml`](../deploy/render/imagem.yaml).
5. Depois de cada montagem, peça uma publicação nova na hospedagem: ela não percebe sozinha que a etiqueta mudou.

- **Voltar a uma versão:** aponte o serviço para `ghcr.io/<dono>/estrata-app:sha-<commit>` da versão desejada.
- **Voltar a montar na hospedagem:** aponte o serviço de novo para o repositório, com o [`render.yaml`](../render.yaml) da raiz.
- **O que vai na imagem:** o código e o endereço público. Nenhuma chave: as variáveis de execução ficam só na hospedagem. Em repositório público, a imagem também é pública.
- **Migrations primeiro:** aplique as do banco antes de publicar a imagem que depende delas ([`atualizacao.md`](atualizacao.md)).

## Ensaio local da imagem de produção

Objetivo: provar que a imagem de produção sobe, atende o endereço configurado e gera links nele. Nada aqui usa banco ou chave de produção. Na raiz do repositório:

1. Construa a imagem.

   ```bash
   docker build -f app/Dockerfile.prod -t estrata-prod \
     --build-arg NEXT_PUBLIC_APP_URL=https://app.exemplo.com.br ./app
   ```

2. Suba um PostGIS descartável e monte o banco só com a base.

   ```bash
   docker network create ensaio-estrata
   docker run -d --name ensaio_pg --network ensaio-estrata -e POSTGRES_PASSWORD=testpw postgis/postgis:17-3.5
   sleep 10   # espere o banco aceitar conexões (confira com: docker exec ensaio_pg pg_isready)
   docker exec ensaio_pg psql -U postgres -c "create database ensaio"
   docker run --rm --network ensaio-estrata -v "$PWD":/repo -w /repo postgis/postgis:17-3.5 \
     db/tools/migrate.sh postgresql://postgres:testpw@ensaio_pg:5432/ensaio
   ```

   Rode também a suíte de acesso contra esse banco ([`banco.md`](banco.md)).

3. Rode a imagem com as variáveis mínimas. Sem e-mail e sem chaves de armazenamento.

   ```bash
   docker run -d --name ensaio_web --network ensaio-estrata -p 127.0.0.1:3100:3000 \
     -e DATABASE_URL_ADMIN=postgresql://postgres:testpw@ensaio_pg:5432/ensaio \
     -e AUTH_BASE_URL=http://auth.invalido.local/auth \
     -e DATA_API_URL=http://dados.invalido.local \
     -e AUTH_ORIGIN=https://app.exemplo.com.br \
     estrata-prod
   ```

4. Roteiro de fumaça (o endereço é simulado com o cabeçalho `Host`):

   | Verificação | Como | Esperado |
   |---|---|---|
   | Saúde | `curl -i http://127.0.0.1:3100/api/health` | 200 e `"db":"up"`. Derrube `ensaio_pg` e repita: 503. |
   | Página de login | `curl -s http://127.0.0.1:3100/login` | 200, título e marca do produto |
   | Manifest e página offline | `/manifest.webmanifest`, `/offline.html` | 200 |
   | Ticket público | `/c/CODIGO-INEXISTENTE` | 200 com a mensagem de código não encontrado |
   | Privacidade e termos | `/privacidade`, `/termos` | 200; sem as variáveis `INSTALACAO_*` mostram "Operador não configurado nesta instalação" |
   | Escrita com `Origin` | `curl -X POST /api/sync -H 'Origin: https://app.exemplo.com.br' -H 'x-forwarded-host: app.exemplo.com.br'`, e com `Origin: https://outro.example` | O primeiro passa pela checagem de origem (a resposta seguinte pode ser 401 por falta de login); o de fora recebe 403 |

5. O que o ensaio local **não** cobre: entrar no sistema, abrir uma ficha, exportar PDF e Excel, ver o e-mail enviado. Isso exige login, API de dados e dados; a pilha de servidor próprio ([`instalacao.md`](instalacao.md), caminho A) cobre todo esse roteiro.

6. Limpeza: `docker rm -f ensaio_web ensaio_pg && docker network rm ensaio-estrata`.

## Primeira empresa e primeiro administrador

Numa instalação nova o banco começa sem nenhuma empresa. O comando `npm run instalacao:criar` cria, numa só transação, a empresa, a primeira concessão, o login do administrador (sem senha), o usuário do aplicativo como administrador da empresa, o vínculo de administrador com a concessão e, **só se a instalação ainda não tem nenhum administrador da plataforma ativo**, o registro de administrador da plataforma (o papel que cria as outras empresas depois, em `/admin/clientes`). Se já existe um, o administrador criado administra só a empresa e o comando diz isso na saída. Administrador da plataforma ativo é o que tem conta não cancelada e login não bloqueado. Ele **não envia e-mail**: imprime um link de uso único, válido por 24 horas, para o administrador definir a senha em `/convite`.

Como rodá-lo está em [`instalacao.md`](instalacao.md) (caminho A, passo 7; caminho B, passo 8). Pré-condições:

1. O esquema do banco está aplicado (`db/tools/migrate.sh`).
2. O serviço de login já subiu e criou as tabelas do esquema `neon_auth` (`user`, `account`, `session`, `verification`). O comando não as cria: sem elas ele para com "suba o serviço de login antes".
3. `DATABASE_URL_ADMIN` é a conexão do **dono** do banco, `NEXT_PUBLIC_APP_URL` é o endereço público e `NODE_ENV=production`. Sem endereço em produção o comando falha com erro de configuração, em vez de gerar link errado. Sem `NODE_ENV=production` ele usa `http://localhost:3000` e avisa.
4. O operador da instalação está configurado ([`configuracao.md`](configuracao.md), seção 5). Não é pré-condição do comando, mas sem as variáveis `INSTALACAO_*` o aceite dos Termos é recusado e o administrador não consegue definir a senha pelo link.

Opções:

| Opção | Efeito |
|---|---|
| `--dry-run` | Confere as pré-condições e mostra o que seria criado. Roda em transação somente leitura: não grava nada. |
| `--forcar` | Permite criar outra empresa quando a instalação já tem administrador da plataforma. Sem ela, o comando recusa e manda usar `/admin/clientes`. Com ela, o administrador criado **não** ganha poder de plataforma; não existe opção que force essa concessão. |
| `--novo-link` | Emite outro link para um administrador que ainda não definiu a senha (o link anterior deixa de valer). |

Regras:

- **Idempotente.** Repetir com os mesmos argumentos não altera nada, diz "Nada a fazer" e não imprime link novo (o link só aparece na criação do login). Uma rodada interrompida é completada: o que faltou é criado; um usuário que existe sem ser administrador vira administrador.
- A empresa é identificada pelo `--slug`. Slug de outra empresa (nome diferente) é recusado, mesmo com `--forcar`. E-mail que já pertence a outra empresa é recusado.
- Um segundo administrador da plataforma não se cria por este comando: quem já é administrador da plataforma concede o papel a outra pessoa da própria empresa, em `/admin/master-admins` (só para usuários da empresa de origem de quem concede).
- Pela tela, `/admin/clientes` → "+ Nova concessão" pede também o nome e o e-mail de quem administra a empresa nova; essa pessoa recebe o convite e administra só a empresa. Se o e-mail já tem conta, o cliente não é criado.
- Conta que já definiu a senha nunca recebe link por este comando; use "Esqueci a senha" na tela de login.
- As linhas de auditoria dessas escritas ficam sem autor, como toda escrita pela conexão do dono.
- As regras de validação (slug em minúsculas, números e hífen; e-mail; nomes com 2 caracteres ou mais) são as do cadastro pela tela.
- O link é credencial: entregue-o por canal seguro e não o grave em registro de execução.
- Teste do comando contra bancos descartáveis: `db/tests/instalacao_primeira_test.sh` ([`banco.md`](banco.md)).
