# Instalação

Este guia leva do repositório recém-clonado até o primeiro login. Há dois caminhos. Escolha um.

| Caminho | Quando escolher | O que você precisa |
|---|---|---|
| **A. Servidor próprio** | Você quer tudo num servidor seu, sem conta em fornecedor. | Um servidor Linux com Docker. |
| **B. Serviços gerenciados** | Você já usa (ou prefere) banco, login, arquivos e e-mail contratados. | Contas nesses serviços e um lugar para rodar um contêiner. |

A referência de todas as variáveis está em [`configuracao.md`](configuracao.md). Atualização, backup e restauração estão em [`atualizacao.md`](atualizacao.md) e [`backup.md`](backup.md).

Palavras que o guia usa:

- **Operador**: a empresa que opera a instalação e responde pelos dados perante a LGPD. Seus dados (razão social, CNPJ, contato) aparecem nos Termos de Serviço.
- **Empresa** (ou cliente): uma empresa que usa o sistema. Uma instalação pode servir várias.
- **Primeiro administrador**: a pessoa que administra a primeira empresa e a plataforma inteira. As empresas seguintes têm cada uma o seu administrador, que administra só a própria empresa.

## Navegadores dos usuários

O visual usa Tailwind 4. Os usuários precisam de **Chrome ou Edge 111, Safari 16.4 ou Firefox 128**, ou versões mais novas. Em navegador mais antigo o sistema mostra, no alto de toda página (a tela de login inclusive), o aviso "Atualize o navegador para usar o sistema".

---

## Caminho A: servidor próprio

Uma pilha de contêineres com banco (Postgres 17 com PostGIS), login, API de dados, armazenamento de arquivos, aplicativo e proxy com HTTPS. Só o proxy publica porta. Os arquivos estão em [`deploy/servidor-proprio/`](../deploy/servidor-proprio/README.md).

### Requisitos

- A lista do que a TI providencia antes, em forma de tabela, está em [`requisitos-servidor.md`](requisitos-servidor.md).
- Linux com Docker e o plugin Compose (`docker compose version` responde).
- `git` e `openssl` (o gerador de segredos usa `openssl`).
- 4 GB de memória livre e 15 GB de disco. As imagens somam cerca de 2,6 GB, mais 1,7 GB da imagem de ferramentas (passo 7). Em repouso a pilha usa cerca de 0,7 GB de memória.
- Para domínio real: dois nomes de DNS apontando para o servidor e as portas 80 e 443 abertas para a internet.
- Para rede local sem domínio, acessada de outro computador: veja "Rede local sem domínio" abaixo.
- Para a primeira execução na própria máquina: as portas 443 e 80 livres (ou veja "Problemas comuns").
- **Firewall do sistema.** Se o servidor tem firewall ativo (por exemplo `ufw` ou `firewalld`), outro computador só conecta depois de alguém com permissão de administrador abrir as portas 443 e 80. Veja "Firewall" na seção "Rede local sem domínio".

### Procedimento

Todos os comandos rodam em `deploy/servidor-proprio/`, salvo onde dito o contrário.

1. Clone o repositório e entre na pasta da pilha.

   ```bash
   git clone <endereço do repositório> estrata
   cd estrata/deploy/servidor-proprio
   ```

2. Gere o arquivo `.env` com segredos aleatórios. Não edite segredos à mão.

   ```bash
   ./scripts/gerar-env.sh
   ```

   O endereço da primeira execução é `https://localhost`. Para domínio real, veja a seção "HTTPS em domínio real" mais abaixo e use a opção `--dominio` já aqui.

3. Guarde uma cópia do `.env` num lugar seguro, fora do servidor, e a atualize depois do passo 4. Sem `CONTA_EMAIL_PEPPER` e sem `BETTER_AUTH_SECRET` a instalação não se recupera de um backup ([`backup.md`](backup.md)).

4. Abra o `.env` e confira a seção "O que você precisa conferir":

   - `EMAIL_REMETENTE`: endereço remetente dos e-mails.
   - `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_SECURE`: o servidor de e-mail. O valor gerado (`correio`) aponta para o servidor de e-mail de teste do passo 5.
   - `INSTALACAO_OPERADOR_NOME`, `INSTALACAO_OPERADOR_CNPJ`, `INSTALACAO_OPERADOR_CIDADE`, `INSTALACAO_OPERADOR_CONTATO`, `INSTALACAO_SUBOPERADORES`, `INSTALACAO_LOCAL_DADOS`: a **identidade do operador**. Os valores gerados são de exemplo. Troque pelos da sua empresa antes de usar de verdade.

   **Por que o operador importa.** Os Termos de Serviço e a política de privacidade citam o operador dos dados. Sem esses seis valores (ou com algum inválido), as páginas `/termos` e `/privacidade` mostram "Operador não configurado nesta instalação" e o sistema **recusa o aceite dos Termos**. Como todo usuário aceita os Termos ao definir a senha, o primeiro administrador não consegue entrar. Detalhes de cada variável: [`configuracao.md`](configuracao.md), seção 5.

5. Suba tudo. O primeiro `up` constrói as imagens do aplicativo e do login. Num servidor com o cache de camadas já pronto levou cerca de 2 min 30 s. Numa máquina limpa leva mais, de acordo com a internet.

   ```bash
   docker compose --profile correio up -d --build
   ```

   O perfil `correio` sobe um servidor de e-mail de teste (Mailpit). As mensagens do sistema aparecem em `http://127.0.0.1:8025` (porta de `CORREIO_PORTA`). Em produção, deixe o perfil de fora e aponte `SMTP_HOST` para o servidor de e-mail da empresa. O servidor de teste só atende a própria máquina; de outra máquina, use um túnel: `ssh -L 8025:127.0.0.1:8025 usuario@servidor`. **Ele guarda as mensagens só na memória:** ao reiniciar a pilha (ou a máquina), as mensagens e os links de convite que ainda não foram usados somem. A porta dele não é publicada na rede por opção do `.env`; para ver as mensagens de outro computador, o túnel acima é o caminho que este guia descreve.

6. Espere os serviços ficarem saudáveis. O `app` é o último. Os serviços `migrar`, `migrar_login` e `arquivos_init` rodam uma vez e terminam (`Exited (0)` é o esperado).

   ```bash
   docker compose ps
   ```

7. Crie a primeira empresa e o primeiro administrador. O comando não envia e-mail. Ele imprime um **link de uso único, válido por 24 horas**, para o administrador definir a senha.

   ```bash
   docker compose --profile ferramentas run --rm ferramentas \
     npm run instalacao:criar -- --empresa "Concessionária Exemplo" --slug concessionaria-exemplo \
     --concessao "Concessão Exemplo" --admin-nome "Ana Exemplo" --admin-email ana@exemplo.com.br
   ```

   Troque os valores pelos da sua empresa e do seu administrador. O `--slug` é o identificador da empresa: minúsculas, números e hífen. Na primeira vez este passo constrói a imagem de ferramentas, que leva alguns minutos.

   O link impresso usa o endereço `APP_URL` do `.env` (por exemplo `https://app.exemplo.internal/convite?...`). Em rede local ele só abre num computador que já resolve esse nome (veja "Rede local sem domínio").

   Anote o link impresso e entregue-o ao administrador por canal seguro. Ele é uma credencial: não o grave em registro de execução. O comando é idempotente: repetir com os mesmos argumentos não altera nada e não imprime link novo. Para conferir antes sem gravar, acrescente `--dry-run`. Todas as opções e regras: [`publicacao.md`](publicacao.md#primeira-empresa-e-primeiro-administrador). Outras empresas se criam depois em `/admin/clientes`, pela tela: o formulário pede o nome e o e-mail de quem administra a empresa nova, e essa pessoa recebe o convite.

8. Abra o link impresso no navegador. Na primeira vez em `https://localhost` o navegador avisa que o certificado não é confiável: é o certificado da autoridade local do proxy. Aceite o aviso. Defina a senha, aceite os termos e entre. Você chega à tela de escolha de obra. Isso vale só para abrir o sistema na própria máquina do servidor. Para outro computador, aceitar o aviso não basta: veja "Rede local sem domínio".

### HTTPS em domínio real

A primeira execução usa um certificado local. Para uso de verdade, use um domínio (seção abaixo) ou, numa rede local sem domínio, a seção "Rede local sem domínio".

1. Aponte o DNS de dois nomes para o servidor, por exemplo `app.empresa.com.br` e `arquivos.empresa.com.br`. O segundo existe porque o navegador busca imagens e anexos por links assinados direto no armazenamento de arquivos.
2. Deixe as portas 80 e 443 abertas para a internet. O Let's Encrypt precisa delas.
3. Gere o `.env` já com os nomes:

   ```bash
   ./scripts/gerar-env.sh --dominio app.empresa.com.br --arquivos arquivos.empresa.com.br
   ```

   Se o `.env` já existe (você começou por `https://localhost`), edite `APP_HOST`, `ARQUIVOS_HOST`, `APP_URL` e `ARQUIVOS_URL`, e deixe `CA_EXTRA` vazio (só em domínio público: com nome `.internal` ou `.local` o valor `/proxy-ca/root.crt` é obrigatório). Não use `--forcar`: ele apaga os segredos gerados.
4. Suba (ou reconstrua) a pilha. O endereço público é gravado no aplicativo na hora da construção, por isso o `--build`.

   ```bash
   docker compose up -d --build
   ```

   O proxy (Caddy) obtém e renova os certificados sozinho. O cookie do aplicativo é `Secure`: sem HTTPS o login não funciona.
5. Se você já criou o primeiro administrador com o endereço antigo, o link dele aponta para o endereço antigo. Emita outro com `--novo-link` (passo 7) depois de trocar o endereço.

### Rede local sem domínio

Use esta seção quando o servidor fica na rede da empresa, não tem nome de DNS público e outros computadores precisam abrir o sistema. Exemplo: servidor em `192.0.2.10`, usuários em computadores e celulares da mesma rede.

Três fatos mudam o roteiro:

- `https://localhost` só serve à própria máquina do servidor.
- O endereço IP sozinho não serve. O sistema precisa de **dois nomes diferentes**: um para o aplicativo e outro para os arquivos. O navegador busca fotos e anexos pelo segundo nome.
- Nomes que terminam em `.internal` ou `.local` não têm certificado público. O proxy (Caddy) cria um certificado **interno**, assinado por uma autoridade que só ele conhece. Cada computador precisa **confiar nessa autoridade**.

Os exemplos usam `app.exemplo.internal`, `arquivos.exemplo.internal` e o IP `192.0.2.10`. Troque pelos seus.

#### No servidor

1. Gere o `.env` com os dois nomes e com o IP do servidor na rede:

   ```bash
   ./scripts/gerar-env.sh --dominio app.exemplo.internal --arquivos arquivos.exemplo.internal --bind 192.0.2.10
   ```

   Para nomes `.internal` e `.local`, o gerador preenche `CA_EXTRA=/proxy-ca/root.crt`. **Não apague esse valor.** Ele faz o aplicativo confiar no certificado interno ao falar com o armazenamento de arquivos. Sem ele, fotos e anexos falham: o registro do aplicativo mostra `UNABLE_TO_GET_ISSUER_CERT_LOCALLY`. Se o `.env` já existia, edite `APP_HOST`, `ARQUIVOS_HOST`, `APP_URL`, `ARQUIVOS_URL` e ponha `CA_EXTRA=/proxy-ca/root.crt` à mão. Não use `--forcar`: ele apaga os segredos.

2. Com `--bind` o proxy escuta só nesse IP. Sem `--bind` ele escuta em toda a rede (`0.0.0.0`).

3. Suba a pilha. O endereço é gravado no aplicativo na construção, por isso o `--build`.

   ```bash
   docker compose --profile correio up -d --build
   ```

4. Copie o certificado raiz do proxy. Troque `estrata` pelo `PROJETO` do `.env`, se for outro:

   ```bash
   docker cp estrata_proxy:/data/caddy/pki/authorities/local/root.crt ./root.crt
   ```

   O arquivo `root.crt` é público. Ele não contém chave privada. Entregue-o aos usuários por qualquer canal.

5. Crie a primeira empresa (passo 7 do procedimento). O link impresso usa o nome `app.exemplo.internal`.

#### Firewall

Se o servidor tem firewall, abra as portas do proxy só para a rede da empresa. Exemplo com `ufw`, para a rede `192.0.2.0/24` (precisa de administrador):

```bash
sudo ufw allow from 192.0.2.0/24 to any port 443,80 proto tcp
```

Com `firewalld`, use a regra equivalente da sua distribuição. Se mudou a porta (`--porta`), abra a porta nova. A tela do servidor de e-mail de teste (porta 8025) só atende a própria máquina e não precisa de regra.

#### Em cada computador que vai usar o sistema

Quem faz estes passos precisa de permissão de administrador no computador.

1. Faça o nome resolver para o IP do servidor. Acrescente esta linha ao arquivo `hosts`:

   ```
   192.0.2.10  app.exemplo.internal  arquivos.exemplo.internal
   ```

   O arquivo fica em `C:\Windows\System32\drivers\etc\hosts` (Windows) e em `/etc/hosts` (Linux e macOS). **Os dois nomes entram na mesma linha.** Melhor: se a rede tem servidor de DNS, peça à TI para cadastrar os dois nomes lá. Assim ninguém edita `hosts`. Celulares não têm um jeito simples de editar `hosts`: use o DNS da rede.

2. Instale o `root.crt` como autoridade raiz confiável. **Aceitar o aviso do navegador não basta.** Sem a autoridade instalada:
   - o navegador avisa a cada abertura e as imagens (que vêm do segundo nome) podem falhar;
   - o **service worker** (o modo offline do campo) **não registra**. O console do navegador mostra `An SSL certificate error occurred when fetching the script`. Sem ele, o modo offline do campo não funciona.

   Windows (terminal como administrador):

   ```bash
   certutil -addstore -f ROOT root.crt
   ```

   macOS:

   ```bash
   sudo security add-trusted-cert -d -r trustRoot -k /Library/Keychains/System.keychain root.crt
   ```

   Linux (Debian e Ubuntu):

   ```bash
   sudo cp root.crt /usr/local/share/ca-certificates/estrata-root.crt && sudo update-ca-certificates
   ```

   Celular: abra o `root.crt` e instale-o como certificado de autoridade, pelas configurações de segurança do aparelho. No iPhone, ative também a confiança em Ajustes, Geral, Sobre, Ajustes de Confiança do Certificado.

3. Feche e abra o navegador. Abra `https://app.exemplo.internal/login`. A tela de entrada abre **sem aviso de certificado**.

Se a tela abre mas o modo offline não registra, a autoridade não foi instalada nesse navegador. O Firefox pode guardar suas próprias autoridades: importe o `root.crt` nele também.

Alternativa sem instalar nada em cada computador: use um domínio real (seção anterior) com um nome público de DNS que aponte para o IP da rede. O Let's Encrypt, porém, precisa alcançar as portas 80 e 443 a partir da internet, ou usar validação por DNS (fora deste guia).

### Como saber que deu certo

- `docker compose ps` mostra `proxy`, `db`, `auth`, `arquivos` e `app` como `healthy` (ou `running`, no `rest`, que não tem teste de saúde) e os três serviços de uma vez só como `Exited (0)`.
- O endereço de saúde do aplicativo responde 200:

  ```bash
  docker compose exec app wget -qO- http://127.0.0.1:3000/api/health
  ```

  Resposta esperada: `{"ok":true,"db":"up","latenciaMs":...}`. De fora da máquina (domínio real): `curl https://app.empresa.com.br/api/health`. Com certificado local, acrescente `-k`.
- `https://localhost/login` (ou o seu endereço) abre a tela de entrada.
- O administrador define a senha pelo link, aceita os termos e chega à escolha de obra.

### Problemas comuns

| Sintoma | Causa | O que fazer |
|---|---|---|
| `/termos` mostra "Operador não configurado nesta instalação"; o administrador não consegue definir a senha | Falta ou está inválida alguma variável `INSTALACAO_*` obrigatória (a tela lista os nomes pendentes) | Corrija o `.env` e rode `docker compose up -d`. A leitura é a cada requisição; basta recriar o `app`. |
| `/api/health` responde 503 com `{"ok":false,"config":"NEXT_PUBLIC_APP_URL"}` | Endereço público ausente na construção da imagem | Na pilha ele vem de `APP_URL`. Confira o `.env` e rode `docker compose up -d --build app`. |
| `/api/health` responde 503 com `"db":"down"` ou `"db":"unreachable"` | Banco parado, ou `DATABASE_URL_ADMIN` ausente ou errada | `docker compose ps db` e `docker compose logs db`. |
| O e-mail do convite não chega e a tela `/admin/usuarios` mostra "O convite foi criado, mas o e-mail não foi enviado" com um link | Nenhum motor de e-mail configurado, ou `EMAIL_REMETENTE` ausente | Copie o link e envie ao usuário. Para corrigir, configure `SMTP_*` e `EMAIL_REMETENTE`. Com o perfil `correio`, veja as mensagens em `http://127.0.0.1:8025`. |
| O mapa mostra "Mapa indisponível" | Sem `MAPA_ESTILO_URL` e sem `NEXT_PUBLIC_MAPTILER_KEY` | Aviso esperado. Configure uma das duas ([`configuracao.md`](configuracao.md), seção 7). |
| `docker compose up` falha por porta 443 ocupada | Outro serviço usa a porta | Gere o `.env` com `--porta 8443` (o endereço vira `https://localhost:8443`). |
| O navegador avisa certificado não confiável | Esperado em `https://localhost`. Em rede local (`.internal`), a autoridade do proxy não está instalada no computador | Em `localhost`, aceite o aviso uma vez. Em rede local, instale o `root.crt` (seção "Rede local sem domínio"). Em domínio real o aviso não deve aparecer. |
| Fotos e anexos falham; o registro do aplicativo mostra `UNABLE_TO_GET_ISSUER_CERT_LOCALLY` | Certificado interno e `CA_EXTRA` vazio no `.env` | Ponha `CA_EXTRA=/proxy-ca/root.crt` no `.env` e rode `docker compose up -d`. |
| O modo offline não registra; o console mostra `An SSL certificate error occurred when fetching the script` | O computador ou o celular não confia na autoridade do proxy | Instale o `root.crt` nesse aparelho (seção "Rede local sem domínio"). |
| De outro computador a página não abre (tempo esgotado) | Firewall do servidor fechado, ou nome sem linha no `hosts` | Abra as portas (seção "Rede local sem domínio") e confira o `hosts` ou o DNS. |
| As imagens e anexos não carregam em `https://localhost` | O navegador não resolveu `arquivos.localhost` | Acrescente `127.0.0.1 arquivos.localhost` ao arquivo `hosts` da máquina (CONFERIR em navegadores além de Chrome e Firefox). |
| `migrar` ou `auth` termina com erro e a pilha não sobe | `.env` ainda com valor de exemplo, ou segredo curto demais (`BETTER_AUTH_SECRET` exige 32 caracteres ou mais) | `docker compose logs migrar auth`. O serviço de login lista as variáveis erradas, sem mostrar valores. |
| O comando do passo 7 imprime "endereço de desenvolvimento" | Esperado em `https://localhost` | Ignore na primeira execução. |

Para parar: `docker compose down` (os dados ficam nos volumes). **Para apagar tudo, inclusive os dados:** `docker compose down -v`. Essa opção destrói o banco e os arquivos.

---

## Caminho B: serviços gerenciados

O mesmo aplicativo, com cada peça num serviço contratado. O aplicativo foi escrito e testado com este conjunto: Postgres com PostGIS, login Better Auth gerenciado e API de dados compatível com PostgREST (os três de um mesmo provedor), um bucket compatível com S3 e um provedor de e-mail transacional. Outro conjunto serve se cumprir o mesmo contrato (descrito abaixo), mas não foi testado: CONFERIR.

### O contrato de cada peça

| Peça | O que o aplicativo exige |
|---|---|
| Banco | Postgres 17 com PostGIS. Uma conexão do **dono** do banco (`DATABASE_URL_ADMIN`). Papéis `anon`, `authenticated` e `authenticator` (o provedor da API de dados costuma criá-los; o `migrate.sh` cria só os que faltarem). |
| Login | Better Auth com sessão por cookie e token assinado de forma assimétrica (ES256, EdDSA ou RS256), com chaves públicas em `<endereço do login>/.well-known/jwks.json`, o papel `authenticated` no token e as tabelas no esquema `neon_auth` (`user`, `account`, `session`, `verification`). |
| API de dados | Compatível com PostgREST, esquema `public`, confiando nas chaves do login e assumindo o papel `authenticated`. A RLS do banco faz o isolamento entre empresas. |
| Arquivos | Bucket compatível com S3, privado (o aplicativo entrega links assinados), alcançável do servidor e do navegador. Um bucket só. |
| E-mail | Resend (chave de API e domínio verificado) ou um servidor SMTP. |
| Hospedagem | Qualquer lugar que rode um contêiner, termine HTTPS e faça a verificação de saúde em `/api/health`. |

### Procedimento

1. **Banco, login e API de dados.** Crie o banco (Postgres 17 com PostGIS). Ative o login gerenciado e a API de dados **antes** de aplicar a base, para o provedor criar os papéis. Anote: a conexão do dono, o endereço do login (termina no caminho base, por exemplo `/auth`) e o endereço da API de dados. Cadastre o endereço público da instalação (passo 4) na lista de origens confiáveis do login.

2. **Arquivos.** Crie um bucket privado e um par de chaves de acesso. Anote o endereço do serviço (`STORAGE_S3_ENDPOINT`), o nome do bucket e as chaves.

3. **E-mail.** Crie a chave do provedor (e verifique o domínio do remetente) ou reúna os dados do SMTP.

4. **Escolha o endereço público**, por exemplo `https://app.exemplo.com.br`. Ele precisa estar definido **antes de construir a imagem**.

5. **Aplique a base do banco.** Precisa de `psql` (versão 16 ou mais nova) e do clone do repositório. Na raiz do repositório:

   ```bash
   db/tools/migrate.sh --dry-run "postgresql://dono:SENHA@host/banco"   # só mostra o que faria
   db/tools/migrate.sh "postgresql://dono:SENHA@host/banco"
   ```

   Saída esperada ao fim: `migrate: 2 migration(s) aplicada(s); última registrada: 0176` (a base `0001` e a `0176_ver_relatorios`; o número cresce a cada migration nova). O script aplica um chão mínimo de plataforma (papéis, funções `auth.uid()` e `auth.jwt()`, esquema de arquivos), depois a base. Detalhes e regras de numeração: [`banco.md`](banco.md) e [`atualizacao.md`](atualizacao.md).

6. **Construa a imagem do aplicativo**, na raiz do repositório:

   ```bash
   docker build -f app/Dockerfile.prod -t estrata-app \
     --build-arg NEXT_PUBLIC_APP_URL=https://app.exemplo.com.br \
     --build-arg NEXT_PUBLIC_MAPTILER_KEY=sua-chave \
     ./app
   ```

   `NEXT_PUBLIC_MAPTILER_KEY` é opcional (sem ela o mapa mostra aviso). Se a hospedagem constrói a imagem por conta própria, cadastre essas variáveis também como argumentos de construção ([`configuracao.md`](configuracao.md)). O arquivo [`render.yaml`](../render.yaml) é um exemplo de descrição para a hospedagem Render.

7. **Rode o aplicativo** com as variáveis de execução. O mínimo:

   | Variável | Valor |
   |---|---|
   | `NEXT_PUBLIC_APP_URL` | o endereço público |
   | `DATABASE_URL_ADMIN` | conexão do dono do banco |
   | `NEON_AUTH_BASE_URL` (ou `AUTH_BASE_URL`) | endereço do login |
   | `NEON_DATA_API_URL` (ou `DATA_API_URL`) | endereço da API de dados |
   | `STORAGE_S3_ENDPOINT`, `STORAGE_S3_BUCKET`, `STORAGE_S3_ACCESS_KEY_ID`, `STORAGE_S3_SECRET_ACCESS_KEY` | o armazenamento |
   | `RESEND_API_KEY` ou `SMTP_HOST` (e `SMTP_*`) | o e-mail |
   | `EMAIL_REMETENTE` | endereço remetente |
   | `CONTA_EMAIL_PEPPER` | segredo aleatório de 32 bytes em hexadecimal; **nunca troque** |
   | `INSTALACAO_OPERADOR_NOME`, `INSTALACAO_OPERADOR_CNPJ`, `INSTALACAO_OPERADOR_CIDADE`, `INSTALACAO_OPERADOR_CONTATO`, `INSTALACAO_SUBOPERADORES`, `INSTALACAO_LOCAL_DADOS` | a identidade do operador (veja o passo 4 do caminho A, e [`configuracao.md`](configuracao.md), seção 5) |

   O contêiner escuta na porta de `PORT` (padrão 3000). Configure a verificação de saúde em `/api/health`. A hospedagem precisa terminar HTTPS: o cookie é `Secure`.

   Gere o segredo do `CONTA_EMAIL_PEPPER` uma vez, com `openssl rand -hex 32`, e guarde-o fora da hospedagem.

8. **Crie a primeira empresa e o primeiro administrador.** A imagem de produção não leva os scripts. Construa a imagem de ferramentas, que leva, e rode o comando contra o banco. O banco e o serviço de login precisam estar de pé (o comando exige as tabelas do esquema `neon_auth`).

   ```bash
   docker build -f deploy/servidor-proprio/Dockerfile.ferramentas -t estrata-ferramentas ./app

   docker run --rm -e NODE_ENV=production \
     -e NEXT_PUBLIC_APP_URL=https://app.exemplo.com.br \
     -e DATABASE_URL_ADMIN="postgresql://dono:SENHA@host/banco" \
     estrata-ferramentas \
     npm run instalacao:criar -- --empresa "Concessionária Exemplo" --slug concessionaria-exemplo \
     --concessao "Concessão Exemplo" --admin-nome "Ana Exemplo" --admin-email ana@exemplo.com.br
   ```

   O comando imprime o link de uso único (24 horas) para o administrador definir a senha. Opções e regras: [`publicacao.md`](publicacao.md#primeira-empresa-e-primeiro-administrador).

9. Abra o link impresso, defina a senha, aceite os termos e entre.

### Como saber que deu certo

- `curl https://app.exemplo.com.br/api/health` responde 200 com `{"ok":true,"db":"up","latenciaMs":...}`.
- `/login` abre a tela de entrada.
- O administrador define a senha pelo link e chega à escolha de obra.

### Problemas comuns

Os mesmos do caminho A (operador não configurado, e-mail não configurado, mapa indisponível), mais estes:

| Sintoma | Causa | O que fazer |
|---|---|---|
| `/api/health` responde 503 com `{"ok":false,"config":"NEXT_PUBLIC_APP_URL"}` | A imagem foi construída sem o endereço público | Reconstrua passando `--build-arg NEXT_PUBLIC_APP_URL=...`. Em execução, defina também a variável de ambiente. |
| Ninguém consegue entrar; o registro do servidor fala em `NEON_AUTH_BASE_URL (ou AUTH_BASE_URL) não configurada` | Falta o endereço do login | Defina `NEON_AUTH_BASE_URL` ou `AUTH_BASE_URL`. |
| O login recusa a origem | O endereço público não está na lista de origens confiáveis do login | Cadastre-o lá. |
| O comando do passo 8 para com "suba o serviço de login antes" | As tabelas do esquema `neon_auth` ainda não existem | Ative o login gerenciado no banco e repita. |
| Erro de PostGIS ao aplicar a base | O banco não tem a extensão PostGIS e o usuário não é superusuário | Peça a um superusuário `create extension postgis with schema public;` no banco e repita. |
| Imagens e anexos não abrem | O endereço do armazenamento não é alcançável do navegador, ou o bucket não existe | Confira `STORAGE_S3_ENDPOINT` e o bucket. |
