# Configuração: referência das variáveis de ambiente

Esta página lista todas as variáveis de ambiente que o aplicativo, o serviço de login e a pilha de servidor próprio leem. Para instalar, siga [`instalacao.md`](instalacao.md). Aqui está só a referência.

Regras gerais:

- Segredo nunca entra em arquivo do repositório. Os valores ficam no `.env` da pilha (servidor próprio), em `app/.env.local` (desenvolvimento) ou no painel de quem hospeda.
- **Execução** quer dizer: o serviço lê o valor a cada requisição ou a cada partida; basta reiniciar. **Construção** quer dizer: o valor é gravado na imagem durante o `docker build` (argumento `ARG`); mudar exige reconstruir a imagem.
- Os exemplos usam valores fictícios (`exemplo.com.br`). Troque pelos seus.
- Os arquivos de modelo são [`app/.env.example`](../app/.env.example) (desenvolvimento e caminho com serviços gerenciados) e [`deploy/servidor-proprio/.env.exemplo`](../deploy/servidor-proprio/.env.exemplo) (servidor próprio).

## 1. Endereço público da instalação

| Variável | Obrigatória | Lida em | Padrão e efeito se faltar | Exemplo |
|---|---|---|---|---|
| `NEXT_PUBLIC_APP_URL` | Sim, em produção | Construção e execução | Origem usada para montar link de e-mail e QR. Em desenvolvimento o padrão é `http://localhost:3000`. Em produção, sem ela o convite falha com erro de configuração e `GET /api/health` responde 503 com `{"ok":false,"config":"NEXT_PUBLIC_APP_URL"}`. Defina antes de construir a imagem. | `https://app.exemplo.com.br` |
| `PORT` | Não | Execução | Porta em que o aplicativo (e o serviço de login) escuta. Padrão `3000`. | `3000` |

## 2. Banco, login e API de dados

O aplicativo fala com três serviços: o banco (conexão direta do dono, só no servidor), o serviço de login (Better Auth) e a API de dados (compatível com PostgREST, que recebe o token do usuário e deixa a RLS decidir o que ele vê).

| Variável | Obrigatória | Lida em | Padrão e efeito se faltar | Exemplo |
|---|---|---|---|---|
| `DATABASE_URL_ADMIN` | Sim | Execução | Conexão Postgres do **dono** do banco. Usada em operações privilegiadas, no `/api/health` e no comando da primeira empresa. Sem ela o health responde 503 com `"db":"unreachable"` e essas operações falham. Nunca vai ao navegador. | `postgresql://dono:SENHA@db:5432/estrata` |
| `NEON_DATABASE_URL` | Não | Execução | Nome antigo, aceito só como alternativa quando `DATABASE_URL_ADMIN` não existe. Em instalação nova use `DATABASE_URL_ADMIN`. | (igual ao acima) |
| `TOPOGRAFIA_DATABASE_URL` | Não | Comando | Conexão do dono do banco usada só pelos comandos de linha de comando `npm run topografia:landxml` (carga da topografia) e `npm run superficie:carga` (carga da superfície topográfica inteira). O aplicativo não lê esta variável; defina-a apenas no terminal de quem roda a carga. Sem ela, `superficie:carga` sai com código 2. | `postgresql://dono:SENHA@db:5432/estrata` |
| `AUTH_BASE_URL` | Sim (esta ou `NEON_AUTH_BASE_URL`) | Execução | Endereço do serviço de login, com o caminho base (`/auth`). Sem ele ninguém consegue entrar (`[session] ... não configurada`). | `http://auth:3000/auth` |
| `NEON_AUTH_BASE_URL` | Sim (esta ou `AUTH_BASE_URL`) | Execução | Mesmo papel de `AUTH_BASE_URL`, nome usado com login gerenciado. Se as duas existem, **vale `NEON_AUTH_BASE_URL`**. | `https://login.exemplo.com.br/auth` |
| `DATA_API_URL` | Sim (esta ou `NEON_DATA_API_URL`) | Execução | Endereço da API de dados (raiz do PostgREST). Sem ele as telas não leem dados. | `http://rest:3000` |
| `NEON_DATA_API_URL` | Sim (esta ou `DATA_API_URL`) | Execução | Mesmo papel de `DATA_API_URL`, nome usado com API gerenciada. Se as duas existem, vale `NEON_DATA_API_URL`. | `https://dados.exemplo.com.br/rest/v1` |
| `AUTH_ORIGIN` | Não | Execução | Cabeçalho `Origin` que o aplicativo envia ao serviço de login. Padrão: o valor de `NEXT_PUBLIC_APP_URL`. Precisa estar na lista de origens confiáveis do login. | `https://app.exemplo.com.br` |
| `NEON_AUTH_ORIGIN` | Não | Execução | Mesmo papel de `AUTH_ORIGIN`; vale primeiro quando as duas existem. | (igual ao acima) |
| `NEON_AUTH_JWT_ISSUER` | Não | Execução | Se definida, o aplicativo só aceita token com este emissor. Sem ela, o emissor não é conferido. No compose vale `http://auth:3000`. | `http://auth:3000` |
| `NEON_AUTH_JWT_AUDIENCE` | Não | Execução | Se definida, o aplicativo só aceita token com esta audiência. Sem ela, não é conferida. | `http://auth:3000` |

O endereço do login, da API de dados e da origem é lido num só ponto, `app/lib/instalacao/servicos.ts`.

## 3. Arquivos (armazenamento S3)

Fotos, anexos e relatórios ficam num bucket compatível com S3. O navegador baixa por links assinados direto no armazenamento, então `STORAGE_S3_ENDPOINT` precisa ser alcançável **do aplicativo e do navegador**, com o mesmo nome (a assinatura depende do cabeçalho `Host`).

O comando `npm run superficie:carga` (carga da superfície topográfica inteira) também lê `STORAGE_S3_ENDPOINT`, `STORAGE_S3_BUCKET`, `STORAGE_S3_ACCESS_KEY_ID`, `STORAGE_S3_SECRET_ACCESS_KEY` e, se houver, `STORAGE_S3_REGION`, do terminal de quem roda o comando. O endereço do armazenamento e o do banco (`TOPOGRAFIA_DATABASE_URL`) precisam ser alcançáveis **dessa máquina**; sem as quatro obrigatórias o comando sai com código 2.

| Variável | Obrigatória | Lida em | Padrão e efeito se faltar | Exemplo |
|---|---|---|---|---|
| `STORAGE_S3_ENDPOINT` | Sim | Execução | Endereço do armazenamento S3. Também entra na política de segurança de conteúdo (CSP). Sem ele, enviar e abrir arquivos falha (`[storage] STORAGE_S3_* não configurado`). | `https://arquivos.exemplo.com.br` |
| `STORAGE_S3_BUCKET` | Sim | Execução | Nome do bucket. O aplicativo usa **um** bucket só. | `estrata-arquivos` |
| `STORAGE_S3_ACCESS_KEY_ID` | Sim | Execução | Chave de acesso. | `sua-chave` |
| `STORAGE_S3_SECRET_ACCESS_KEY` | Sim | Execução | Segredo da chave. | `seu-segredo` |
| `STORAGE_S3_REGION` | Não | Execução | Região da assinatura. Padrão `auto`. | `auto` |
| `STORAGE_SHAREPOINT_TENANTS` | Não | Execução | Lista (UUIDs de cliente separados por vírgula) de clientes cujos arquivos vão para o SharePoint (Microsoft Graph) em vez do S3. Vazio ou ausente: ninguém. Se usar, defina também as cinco `SP_*` obrigatórias abaixo (todas menos `SP_REFRESH_TOKEN`) e, na primeira vez, `SP_REFRESH_TOKEN`. | `00000000-0000-0000-0000-000000000000` |
| `SP_TENANT_ID` | Só com SharePoint | Execução | Diretório (tenant) do Microsoft Entra. | `00000000-0000-0000-0000-000000000000` |
| `SP_CLIENT_ID` | Só com SharePoint | Execução | Identificador do aplicativo registrado no Entra. | `00000000-0000-0000-0000-000000000000` |
| `SP_CLIENT_SECRET` | Só com SharePoint | Execução | Segredo do aplicativo. Dele deriva também a chave que cifra o token de renovação guardado no banco. | `seu-segredo` |
| `SP_DRIVE_ID` | Só com SharePoint | Execução | Biblioteca de documentos que recebe os arquivos. | `b!exemplo` |
| `SP_ROOT_ITEM_ID` | Só com SharePoint | Execução | Pasta raiz dentro da biblioteca. | `01EXEMPLO` |
| `SP_REFRESH_TOKEN` | Só com SharePoint, na primeira vez | Execução | Token de renovação inicial de quem consentiu; depois o banco guarda o mais novo. Sem linha no banco e sem esta variável, o envio ao SharePoint falha. | `seu-token` |

## 4. E-mail

Há dois motores. Escolha um.

- **Resend**: define `RESEND_API_KEY`.
- **SMTP**: define `SMTP_HOST`.
- Com os dois definidos vale o Resend, salvo `EMAIL_MOTOR=smtp`.
- Sem nenhum, nenhum e-mail sai e o convite de usuário mostra o link ao administrador para ele enviar à mão (tela `/admin/usuarios`).

| Variável | Obrigatória | Lida em | Padrão e efeito se faltar | Exemplo |
|---|---|---|---|---|
| `EMAIL_REMETENTE` | Sim, em produção | Execução | Endereço remetente (o nome exibido vem da marca). Sem ela, em produção, nenhum e-mail sai e o servidor registra erro. Em desenvolvimento vale `nao-responda@exemplo.com.br`. Com o Resend, o domínio precisa estar verificado lá. | `nao-responda@exemplo.com.br` |
| `EMAIL_RESPONDER_PARA` | Não | Execução | Endereço para onde vão as respostas dos e-mails do sistema (Reply-To; vale para o Resend e para o SMTP). Sem ela, a resposta vai ao remetente. Se não for um e-mail válido, o e-mail sai sem ele e o servidor registra aviso. | `contato@exemplo.com.br` |
| `RESEND_API_KEY` | Não | Execução | Liga o motor Resend. | `re_sua-chave` |
| `SMTP_HOST` | Não | Execução | Liga o motor SMTP. | `smtp.exemplo.com.br` |
| `SMTP_PORT` | Não | Execução | Padrão `587`, ou `465` quando `SMTP_SECURE` é verdadeiro. Valor inválido cai no padrão. | `587` |
| `SMTP_USER` | Não | Execução | Usuário do SMTP. A autenticação só liga com usuário **e** senha. | `usuario@exemplo.com.br` |
| `SMTP_PASS` | Não | Execução | Senha do SMTP. | `sua-senha` |
| `SMTP_SECURE` | Não | Execução | `1` ou `true`: TLS implícito (porta 465). Vazio ou outro valor: a conexão sobe para TLS por STARTTLS quando o servidor oferece. | `true` |
| `EMAIL_MOTOR` | Não | Execução | `smtp` ou `resend`: força o motor quando os dois estão configurados. Se o motor pedido não está configurado, nada é enviado. | `smtp` |

## 5. Operador dos dados (LGPD)

Os Termos de Serviço e a nota de privacidade são **modelos do produto**. Quem opera a instalação preenche a própria identidade por estas variáveis. O código não traz nome, CNPJ, cidade, contato, fornecedores nem local de dados de ninguém. Cada empresa cliente tem a própria política de privacidade, gravada no banco.

As seis primeiras são obrigatórias em conjunto. Se falta qualquer uma, ou o valor é inválido, as páginas `/termos` e `/privacidade` mostram "Operador não configurado nesta instalação" com a lista das variáveis pendentes, e o aceite dos Termos (tela `/aceite` e definição de senha por convite) é **recusado no servidor**. Quem já aceitou continua usando o sistema. Por isso o primeiro administrador não consegue definir a senha sem elas. Todas são lidas na execução, a cada requisição, só por `app/lib/instalacao/config.ts`.

| Variável | Obrigatória | Padrão e efeito se faltar | Exemplo |
|---|---|---|---|
| `INSTALACAO_OPERADOR_NOME` | Sim | Razão social do operador, como na identificação formal dos textos. | `EXEMPLO SERVIÇOS LTDA` |
| `INSTALACAO_OPERADOR_CNPJ` | Sim | CNPJ do operador, 14 dígitos, com ou sem máscara. Inválido conta como pendente. | `00.000.000/0001-91` |
| `INSTALACAO_OPERADOR_CIDADE` | Sim | Cidade e UF. | `Cidade Exemplo/UF` |
| `INSTALACAO_OPERADOR_CONTATO` | Sim | E-mail do operador para assuntos de privacidade. Precisa ser um e-mail válido. | `privacidade@exemplo.com.br` |
| `INSTALACAO_SUBOPERADORES` | Sim | Fornecedores que tratam dados em nome do operador (Anexo II dos Termos). Lista JSON em uma linha, com `nome`, `servico` e `pais` em cada item. JSON inválido conta como pendente. | `[{"nome":"Servidor próprio","servico":"Banco, login e arquivos","pais":"Brasil"}]` |
| `INSTALACAO_LOCAL_DADOS` | Sim | Uma ou duas frases sobre onde os dados ficam. | `Os dados ficam no servidor da empresa, no Brasil.` |
| `INSTALACAO_OPERADOR_NOME_CURTO` | Não | Forma curta usada no corpo dos textos. Padrão: a razão social. | `Exemplo` |
| `INSTALACAO_SUBOPERADORES_POLITICA` | Não | Tabela de fornecedores da seção 5 do modelo de política, no mesmo formato JSON. Padrão: a lista dos Termos. | (igual à lista acima) |
| `INSTALACAO_NOTA_TRANSFERENCIA` | Não | Frase dos Termos sobre onde a plataforma roda e o plano de mudança. Sem ela, a frase é omitida. | `A plataforma roda no servidor da empresa.` |

Observações:

- Se todos os fornecedores ficam no Brasil, os textos dizem que não há transferência internacional. Se algum fica fora, os textos pedem as cláusulas-padrão da ANPD.
- Os textos são modelos. As medidas de segurança (Anexo I) e as frases sobre fornecedores nas finalidades da política descrevem uma instalação de referência. Faça a revisão jurídica do operador antes de publicar.
- Trocar a entidade operadora, ou os fornecedores de forma relevante, exige subir `TERMOS_VERSAO` (em `app/lib/lgpd/termos.ts`), para a mudança ficar registrada nas páginas e nos próximos aceites. Isso não pede novo aceite a ninguém: o novo aceite só nasce de uma nova versão da política cadastrada pelo cliente. Mudar só o contato não exige.
- No `.env` do servidor próprio, `INSTALACAO_SUBOPERADORES` vai entre aspas simples, porque o JSON tem aspas duplas.

## 6. Conta cancelada

| Variável | Obrigatória | Lida em | Padrão e efeito se faltar | Exemplo |
|---|---|---|---|---|
| `CONTA_EMAIL_PEPPER` | Sim (a pilha de servidor próprio exige) | Execução | Segredo do HMAC do e-mail de contas canceladas, único rastro do e-mail depois do cancelamento. Sem ele, cancelar e restaurar conta recusam (falha fechada) e o convite segue. **Nunca troque nem perca**: contas canceladas deixam de ser reconhecíveis. Guarde cópia fora do servidor ([`backup.md`](backup.md)). | `64-caracteres-hexadecimais` |

## 7. Mapa

O mapa mostra um aviso ("Mapa indisponível") quando não há estilo configurado nem chave do MapTiler.

**Servidor próprio:** o padrão é o estilo aberto "liberty" do OpenFreeMap (`https://tiles.openfreemap.org/styles/liberty`), sem chave. O `.env.exemplo` traz esse valor; o compose também o usa quando `MAPA_ESTILO_URL` nem existe no `.env`. O navegador de cada usuário precisa de internet até `tiles.openfreemap.org` (a CSP libera esse endereço a partir da variável). Não há satélite. É serviço de terceiro, sem contrato e sem garantia de disponibilidade. A atribuição OpenStreetMap/OpenMapTiles aparece no mapa. Para usar a chave do MapTiler: deixe `MAPA_ESTILO_URL=` vazio, preencha `NEXT_PUBLIC_MAPTILER_KEY` e reconstrua a imagem. A instalação hospedada (chave do MapTiler) não muda.

| Variável | Obrigatória | Lida em | Padrão e efeito se faltar | Exemplo |
|---|---|---|---|---|
| `MAPA_ESTILO_URL` | Não | Execução | Endereço do estilo (`style.json`) de um servidor de mapas. Vence a chave do MapTiler quando as duas existem. O servidor entrega o valor ao navegador a cada página; o host entra na CSP. Só `http` e `https`. O **navegador de cada usuário** busca o estilo (e as peças do mapa que ele indica) direto desse servidor: o computador do usuário precisa de acesso a ele, mesmo numa rede local. | `https://mapas.exemplo.com.br/estilo.json` |
| `MAPA_ESTILO_HIBRIDO_URL` | Não | Execução | Estilo de satélite. Sem ele, o mapa híbrido usa o estilo base. | `https://mapas.exemplo.com.br/satelite.json` |
| `NEXT_PUBLIC_MAPTILER_KEY` | Não | Construção | Chave do MapTiler (plano gratuito serve para começar). Sem ela e sem `MAPA_ESTILO_URL`, o mapa mostra o aviso. | `sua-chave` |
| `NEXT_PUBLIC_MAPA_ESTILO_URL` | Não | Construção | Alternativa de construção a `MAPA_ESTILO_URL`. A imagem `app/Dockerfile.prod` **não declara** este argumento, então passá-lo ao `docker build` não tem efeito: use `MAPA_ESTILO_URL`. | `https://mapas.exemplo.com.br/estilo.json` |
| `NEXT_PUBLIC_MAPA_ESTILO_HIBRIDO_URL` | Não | Construção | Alternativa de construção a `MAPA_ESTILO_HIBRIDO_URL`, com a mesma limitação. | `https://mapas.exemplo.com.br/satelite.json` |

## 8. Monitoramento e registro

| Variável | Obrigatória | Lida em | Padrão e efeito se faltar | Exemplo |
|---|---|---|---|---|
| `NEXT_PUBLIC_SENTRY_DSN` | Não | Construção | Endereço do projeto Sentry para registro de erros. Sem ele o Sentry fica desligado. Dele sai também o host liberado na CSP. | `https://CHAVE@o0.ingest.sentry.io/0` |
| `MONITORAMENTO_ATIVO` | Não | Execução | `1` ou `true` liga o envio de erros ao Sentry em produção; `0` ou `false` desliga. Sem ela o Sentry fica desligado, salvo `RENDER=true`. | `1` |
| `RENDER` | Não | Execução | Sinônimo de `MONITORAMENTO_ATIVO=1` quando esta não está definida. A hospedagem Render define `RENDER=true` sozinha. | `true` |
| `LOG_LEVEL` | Não | Execução | Nível de registro (`pino`) do aplicativo e do serviço de login. Padrão `info`. | `info` |

## 9. Serviço de login (`auth/`)

Estas variáveis são do serviço de login do servidor próprio. Quem usa login gerenciado não as define. O serviço recusa subir, e diz quais estão erradas (sem mostrar valores), se faltar uma obrigatória.

| Variável | Obrigatória | Lida em | Padrão e efeito se faltar | Exemplo |
|---|---|---|---|---|
| `DATABASE_URL` | Sim | Execução | Conexão Postgres do serviço, com um papel que só enxerga o esquema `neon_auth` (`auth_servico` na pilha). | `postgresql://auth_servico:SENHA@db:5432/estrata` |
| `BETTER_AUTH_SECRET` | Sim | Execução | Segredo do serviço, 32 caracteres ou mais; valores de exemplo (`troque...`) são recusados. Cifra as chaves de assinatura dos tokens guardadas no banco. Trocar depois obriga a apagar essas chaves (`neon_auth.jwks`) e desloga todos. | `64-caracteres-hexadecimais` |
| `BETTER_AUTH_URL` | Sim | Execução | Endereço do próprio serviço, sem caminho. É o emissor e a audiência dos tokens. | `http://auth:3000` |
| `AUTH_BASE_PATH` | Não | Execução | Caminho base. Padrão `/auth`. | `/auth` |
| `AUTH_TRUSTED_ORIGINS` | Sim | Execução | Origens do aplicativo, separadas por vírgula, completas e sem curinga. | `https://app.exemplo.com.br` |
| `AUTH_JWKS_ARQUIVO` | Não | Execução | Caminho absoluto do arquivo onde o serviço grava as chaves públicas para a API de dados. Sem ele, o serviço não publica o arquivo. | `/jwks/jwks.json` |
| `AUTH_JWKS_INTERVALO_S` | Não | Execução | De quantos em quantos segundos o serviço confere se as chaves mudaram. Padrão `5` (1 a 3600). | `5` |
| `AUTH_JWKS_ESPERA_MS` | Não | Execução | Espera, em milissegundos, entre criar a chave nova e emitir o primeiro token com ela. Padrão `500` (0 a 5000). | `500` |
| `AUTH_JWKS_ROTACAO_DIAS` | Não | Execução | Idade, em dias, em que a chave de assinatura rotaciona. Padrão `90`; `0` nunca rotaciona. | `90` |
| `AUTH_JWKS_GRACA_DIAS` | Não | Execução | Dias em que a chave antiga continua valendo depois da rotação. Padrão `2`. | `2` |
| `AUTH_JWT_VALIDADE_S` | Não | Execução | Segundos de vida do token de acesso. Padrão `300` (120 a 900). Depois de "Sair" ou de trocar a senha, o token que o navegador já tinha vale até vencer; o aplicativo o renova sozinho 60 s antes do fim. Abaixo de 120 a renovação ficaria quase contínua. | `300` |
| `AUTH_MIGRACAO_URL` | Não | Execução | Usada só pelo comando `npm run migrar` do serviço: conexão do **dono** do banco. Sem ela vale `DATABASE_URL`. | `postgresql://postgres:SENHA@db:5432/estrata` |
| `AUTH_DB_PAPEL` | Não | Execução | Papel que o `npm run migrar` autoriza no esquema `neon_auth`. Padrão `auth_servico`. | `auth_servico` |

Sem variável de ambiente própria: a espera crescente nas tentativas de senha (por conta e por lugar: 0, 0, 0, 5, 15, 30, 60, 120, 300 e 900 segundos, esquecida depois de 24 horas; teto de 50 falhas por dia por conta, que liga um modo cauteloso por 24 horas, no qual os lugares desconhecidos dividem 10 tentativas por hora; lugares conhecidos por 30 dias) e a pausa de 10 segundos depois de uma renovação de token que falhou por indisponibilidade são fixas (banco, migration `0188`, e código do aplicativo). Não há parâmetro para ajustá-las. Os identificadores de conta e de lugar são hashes feitos com `CONTA_EMAIL_PEPPER` (seção 6); sem ela o aplicativo usa SHA-256 simples e avisa no log, e o IP fica fácil de adivinhar por força bruta. Trocar o segredo apenas zera as esperas em andamento.

## 10. Variáveis só da pilha de servidor próprio

Estas variáveis são lidas pelo `docker compose` e pelos scripts de `deploy/servidor-proprio/`, não pelo aplicativo diretamente. O `scripts/gerar-env.sh` preenche as que são endereço ou segredo.

| Variável | Obrigatória | Padrão e efeito | Exemplo |
|---|---|---|---|
| `PROJETO` | Não | Nome do projeto do compose; prefixo de contêineres e volumes. Padrão `estrata`. | `estrata` |
| `APP_HOST` | Sim | Nome do aplicativo no proxy. | `app.exemplo.com.br` |
| `ARQUIVOS_HOST` | Sim | Nome do armazenamento no proxy (segundo nome). | `arquivos.exemplo.com.br` |
| `PROXY_PORTA` | Não | Porta HTTPS do proxy. Padrão `443`. | `443` |
| `PROXY_HTTP_PORTA` | Não | Porta HTTP do proxy (usada para obter certificado). Padrão `80`. | `80` |
| `PROXY_BIND` | Não | Interface em que o proxy escuta. Padrão `0.0.0.0` (toda a rede); use o IP do servidor na rede local para escutar só nele, ou `127.0.0.1` para ensaiar só na própria máquina. O firewall do sistema continua valendo: abra as portas ([`instalacao.md`](instalacao.md), "Rede local sem domínio"). | `192.0.2.10` |
| `APP_URL` | Sim | Endereço público do aplicativo; vira `NEXT_PUBLIC_APP_URL` na construção e `AUTH_ORIGIN`. | `https://app.exemplo.com.br` |
| `ARQUIVOS_URL` | Sim | Endereço público do armazenamento; vira `STORAGE_S3_ENDPOINT`. | `https://arquivos.exemplo.com.br` |
| `CA_EXTRA` | Não | Certificado raiz da autoridade interna do proxy. **Obrigatório** quando os nomes têm certificado interno do Caddy: `localhost`, `*.localhost`, `*.internal` e `*.local` (o `gerar-env.sh` já o preenche). Sem ele o aplicativo não fala com o armazenamento de arquivos (erro UNABLE_TO_GET_ISSUER_CERT_LOCALLY no registro) e fotos e anexos falham. Em domínio público fica vazio. Não faz os navegadores confiarem: cada computador instala o `root.crt` ([`instalacao.md`](instalacao.md), "Rede local sem domínio"). | `/proxy-ca/root.crt` |
| `POSTGRES_DB` | Não | Nome do banco. Padrão `estrata`. | `estrata` |
| `POSTGRES_PASSWORD` | Sim | Senha do superusuário `postgres` do banco. | `48-caracteres-hexadecimais` |
| `REST_SENHA` | Sim | Senha do papel `authenticator` da API de dados. | `48-caracteres-hexadecimais` |
| `AUTH_DB_SENHA` | Sim | Senha do papel `auth_servico` do login. | `48-caracteres-hexadecimais` |
| `CORREIO_PORTA` | Não | Porta (só em `127.0.0.1`) da tela do servidor de e-mail de teste. Padrão `8025`. Esse servidor perde as mensagens quando a pilha reinicia. | `8025` |

Também vêm do `.env` e já constam nas seções anteriores: `BETTER_AUTH_SECRET`, `CONTA_EMAIL_PEPPER`, `STORAGE_S3_*`, `EMAIL_REMETENTE`, `SMTP_*`, `MAPA_ESTILO_URL`, `NEXT_PUBLIC_MAPTILER_KEY`, `INSTALACAO_*`, `AUTH_JWKS_*` e `LOG_LEVEL`.

No compose, o aplicativo recebe `AUTH_BASE_URL`, `DATA_API_URL`, `AUTH_ORIGIN`, `NEON_AUTH_JWT_ISSUER`, `NEON_AUTH_JWT_AUDIENCE` e `DATABASE_URL_ADMIN` montados pelo próprio compose (a partir de `POSTGRES_PASSWORD`, `POSTGRES_DB` e `APP_URL`); você não os escreve no `.env`.

## 11. Variáveis só de teste e de ferramentas

| Variável | Onde | Efeito |
|---|---|---|
| `DATABASE_URL` | `db/tools/migrate.sh`, `npm run test:rls` | Conexão Postgres usada quando a URL não é passada como argumento. Não confunda com a `DATABASE_URL` do serviço de login. |
| `MIGRACOES_DIR` | `db/tools/migrate.sh` | Outra pasta de migrations. Só os testes usam. |
| `NODE_ENV` | aplicativo, comando da primeira empresa | `production` nas imagens. O comando da primeira empresa precisa dela para exigir o endereço público. |
| `BASE`, `TELAS_EMAIL`, `SENHA_ARQUIVO`, `TELAS_OBRA`, `TELAS_FICHA` | `app/scripts/medir-largura-celular.mjs` | Endereço do aplicativo no ar, usuário de teste, arquivo com a senha dele, obra e ficha usadas na medição. |
| `LARGURAS`, `ALTURA_REF`, `SO`, `ROTAS_JSON`, `SAIDA`, `JSON_SAIDA` | `app/scripts/medir-largura-celular.mjs` | Larguras e altura da janela, filtro de telas, lista extra de rotas, pasta das capturas e arquivo do resultado. |

## 12. Segredos do GitHub da cópia diária

Não são variáveis do aplicativo: ficam em **Settings, Secrets and variables, Actions** do repositório e só o fluxo `.github/workflows/copia-diaria.yml` os lê. Sem os obrigatórios, o fluxo agendado termina com o aviso "Cópia desligada" e o manual falha com a lista do que falta. Os valores de armazenamento são os mesmos da cópia antiga (`BACKUP_S3_*`), cadastrados com estes nomes novos; a cópia nova grava só na pasta `estrata/db-backups/` do bucket. Passo a passo e origem de cada valor: [`backup.md`](backup.md), seção 6.

| Segredo | Obrigatório | Lido em | Efeito se faltar | Exemplo |
|---|---|---|---|---|
| `COPIA_BANCO_URL` | Sim | Fluxo da cópia | Sem ele a cópia não roda. Endereço de conexão direta (sem `-pooler`) de um usuário só de leitura. | `postgresql://leitor:senha@servidor:5432/estrata` |
| `COPIA_AGE_RECIPIENT` | Sim | Fluxo da cópia | Sem ele a cópia não roda: o arquivo nunca sobe sem cifra. Chave pública do age. | `age1...` |
| `COPIA_S3_ENDPOINT` | Sim | Fluxo da cópia | Sem ele a cópia não roda. Endereço do armazenamento privado. | `https://conta.r2.cloudflarestorage.com` |
| `COPIA_S3_BUCKET` | Sim | Fluxo da cópia | Sem ele a cópia não roda. Nome do bucket privado. | `copias-estrata` |
| `COPIA_S3_ACCESS_KEY_ID` | Sim | Fluxo da cópia | Sem ele a cópia não roda. | `identificador-da-chave` |
| `COPIA_S3_SECRET_ACCESS_KEY` | Sim | Fluxo da cópia | Sem ele a cópia não roda. | `senha-da-chave` |
| `COPIA_AGE_IDENTITY` | Não | Fluxo da cópia | Sem ele o fluxo não reabre o arquivo cifrado no teste (a restauração é testada antes de cifrar). Chave privada do age; só cadastre se aceitar guardá-la no GitHub. | `AGE-SECRET-KEY-...` |

## Divergências conhecidas entre os modelos

- `app/.env.example` traz a lista do caminho com serviços gerenciados; `deploy/servidor-proprio/.env.exemplo` traz a do servidor próprio. Os dois são complementares, não cópias.
- O `.env.exemplo` do servidor próprio usa nomes neutros (`AUTH_BASE_URL`, `DATA_API_URL`); o `render.yaml` cita os nomes `NEON_*`. Os dois valem; com os dois definidos, vence o `NEON_*`.
