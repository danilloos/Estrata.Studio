# Requisitos do servidor

Esta página é para a equipe de TI de quem vai instalar o PaviTrack.Studio em servidor próprio ([`instalacao.md`](instalacao.md), caminho A). Ela lista o que providenciar **antes** de começar. A instalação em si está em [`instalacao.md`](instalacao.md).

Convenções desta página:

- **Medido** quer dizer: visto no ensaio do projeto, numa instalação pequena (7 usuários, 2 obras, poucas fotos). Instalação maior usa mais.
- **Recomendação** quer dizer: folga sugerida pelo projeto. Ninguém mediu.
- **Não conferido** quer dizer: o projeto não testou.

## O que o servidor precisa ter

| Item | Valor | Origem |
|---|---|---|
| Sistema | Linux com Docker e o plugin Compose (`docker compose version` responde). No ensaio: Ubuntu 24.04, Docker 29.10, Compose 5.8. A versão mínima de cada um não foi determinada. | Medido (versões do ensaio) |
| Programas | `git` e `openssl` | [`instalacao.md`](instalacao.md), Requisitos |
| Memória | A pilha inteira usou cerca de 0,67 GiB em repouso (aplicativo 145 MiB, API de dados 95, login 36, banco 85, arquivos 152, proxy 23, correio de teste 8). Os limites dos contêineres somam 6,8 GB. | Medido |
| Memória livre a reservar | 4 GB | Recomendação |
| CPU | 2 vCPU | Recomendação |
| Disco | Imagens: cerca de 2,6 GB, mais 1,7 GB da imagem de ferramentas (usada uma vez, para criar a primeira empresa). Banco: 126 MB. Arquivos: menos de 1 MB. Reserve 15 GB para imagens e crescimento, **mais** o espaço das fotos e das cópias de segurança. | Medido (uso) e recomendação (15 GB) |

Cada foto de campo ocupa espaço no volume `arquivos`. O projeto não mediu o tamanho médio de uma foto de celular. Estime pelo seu caso e some às cópias de segurança (7 cópias, por padrão).

## Tabela do que a TI providencia

| Item | Quem providencia | Como conferir |
|---|---|---|
| Servidor Linux com Docker e Compose | TI do cliente | `docker compose version` responde |
| 4 GB de memória livre, 2 vCPU, 15 GB de disco mais fotos e cópias | TI do cliente | `free -h` e `df -h` |
| Nome de DNS do aplicativo, por exemplo `app.empresa.com.br`, apontando para o servidor | TI do cliente | `nslookup app.empresa.com.br` devolve o IP do servidor |
| Segundo nome de DNS, para os arquivos (por exemplo `arquivos.empresa.com.br`), apontando para o mesmo servidor | TI do cliente | `nslookup arquivos.empresa.com.br` devolve o mesmo IP |
| Portas 80 e 443 abertas, na internet (domínio real) ou só na rede da empresa (rede interna) | TI do cliente | De fora do servidor: `curl -I https://app.empresa.com.br/api/health` responde 200 |
| Firewall do servidor (por exemplo `ufw` ou `firewalld`) liberando as portas acima | TI do cliente (precisa de administrador) | Outro computador abre a página de entrada |
| Certificado: automático em domínio real (Let's Encrypt, pelo próprio proxy); interno em rede local (cada computador instala o `root.crt`) | Domínio real: ninguém, o proxy obtém. Rede interna: TI do cliente | Navegador abre `/login` sem aviso de certificado |
| E-mail de saída: servidor SMTP da empresa (ou serviço de e-mail), com endereço remetente | TI do cliente | Convite de teste chega à caixa de um usuário |
| Chave de mapa (opcional) | Quem opera o sistema | A tela de mapa mostra o mapa, não o aviso "Mapa indisponível" |
| Destino das cópias de segurança, **fora do servidor** (outro disco ou outra máquina) | TI do cliente | Uma cópia de hoje existe no destino |
| Par de chaves `age` para cifrar as cópias; guarda da chave privada | TI do cliente | A chave privada abre uma cópia (teste de restauração, [`backup.md`](backup.md), seção 5) |
| Janela de atualização e quem executa | TI do cliente e quem opera | Combinado por escrito |
| Monitoramento mínimo de `/api/health` | TI do cliente | O alarme dispara com o aplicativo parado |
| Monitoramento diário de `/api/rotinas` | TI do cliente | O alarme dispara quando a resposta não é 200 (aviso de prazo ou resumo semanal parado, ou e-mail recusado) |
| Operador dos dados (LGPD) e seus dados nos Termos | Quem opera o sistema | `/termos` mostra o operador, não "Operador não configurado" |

## Detalhes

### Portas e nomes

- O proxy publica as portas 443 e 80. Nenhum outro serviço publica porta na rede. Isso vem da configuração em `deploy/servidor-proprio/`.
- O 80 serve à emissão do certificado. Não o feche em domínio real.
- O sistema precisa de **dois nomes diferentes**: um para o aplicativo e outro para os arquivos. O navegador busca fotos e anexos pelo segundo nome. O endereço IP sozinho não serve.
- Se a porta 443 já está em uso, o gerador do `.env` aceita outra porta (`--porta`); o endereço passa a levar essa porta.

### Domínio real com certificado automático

- Os dois nomes de DNS apontam para o servidor.
- As portas 80 e 443 alcançam o servidor a partir da internet. O Let's Encrypt precisa delas.
- O proxy obtém e renova os certificados sozinho. Não há passo manual.
- Quem usa o sistema pela internet (por exemplo, o apontador no celular, pela rede de dados) não instala nada.
- Servidor exposto na internet pede atualização em dia ([`atualizacao.md`](atualizacao.md)).

### Rede interna com certificado próprio

- Use nomes `.internal` ou `.local` e o IP do servidor na rede (`--bind`).
- Cada computador precisa de uma linha no arquivo `hosts`, ou a rede precisa de DNS interno com os dois nomes. Celular não edita `hosts`: use DNS interno.
- Cada computador e celular precisa instalar o certificado raiz do proxy (`root.crt`). Sem isso, o modo offline do campo não registra.
- O passo a passo está em [`instalacao.md`](instalacao.md), seção "Rede local sem domínio".

### E-mail de saída

- O sistema envia convites, "esqueci a senha" e avisos. Sem e-mail configurado, a tela mostra o link do convite e o administrador o envia por outro meio.
- Configure `EMAIL_REMETENTE` e `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_SECURE` no `.env`.
- O servidor de e-mail de teste (perfil `correio`) guarda as mensagens só na memória e atende só a própria máquina. Não use em produção.
- Envio por SMTP externo real: **não conferido** no ensaio.

### Mapa

- No servidor próprio, o fundo do mapa vem pronto: o estilo aberto "liberty" do OpenFreeMap (`https://tiles.openfreemap.org/styles/liberty`), sem chave. O modelo `.env.exemplo` já traz esse valor em `MAPA_ESTILO_URL`.
- O **navegador de cada usuário** busca o estilo e as peças do mapa direto em `tiles.openfreemap.org`. O computador ou celular do usuário precisa de internet até esse endereço. O servidor não precisa de saída para ele.
- Não há mapa de satélite: o botão do híbrido mostra o mesmo estilo.
- O OpenFreeMap é um serviço de terceiro, **sem contrato e sem garantia de disponibilidade**. Se ele sair do ar, o mapa fica em branco; o resto do sistema funciona. A atribuição OpenStreetMap/OpenMapTiles aparece no canto do mapa e deve ser mantida.
- Para trocar pela chave do MapTiler: deixe `MAPA_ESTILO_URL=` vazio no `.env`, preencha `NEXT_PUBLIC_MAPTILER_KEY` e reconstrua a imagem (`docker compose build app`).
- Sem estilo e sem chave (variável vazia e sem chave), o mapa mostra "Mapa indisponível".
- Variáveis: [`configuracao.md`](configuracao.md), seção 7.

### Consulta de CNPJ

O cadastro de usina e de outras empresas pode consultar o CNPJ na BrasilAPI. Sem internet, essa consulta falha. O ensaio **não testou** esse caminho. O resto do cadastro não foi verificado sem ela.

### Cópia de segurança

- Destino **fora do servidor**: um disco na mesma máquina não protege contra falha do disco. O script grava numa pasta local; levar a pasta para fora (`rsync`, `rclone` ou cópia de rede) fica com a TI. Isso não vem pronto.
- O script cifra com a chave **pública** `age`. A chave **privada** fica com a TI do cliente, em pelo menos dois lugares fora do servidor. Sem ela nenhuma cópia abre.
- O arquivo `.env` não entra no script. Guarde-o à parte, cifrado. `CONTA_EMAIL_PEPPER` e `BETTER_AUTH_SECRET` precisam estar nessa cópia.
- Durante a cópia o sistema fica parado de 26 s a 52 s (medido, instalação pequena). Escolha uma hora sem uso.
- Guia completo: [`backup.md`](backup.md).

### Atualização

- Quem executa: uma pessoa da TI com acesso ao servidor, que também usa o Docker.
- Janela: reserve cerca de 5 minutos sem uso. Medido: 1 min 12 s a 1 min 20 s para o `up -d --build`, mais 20 a 30 s até o aplicativo ficar saudável, mais a cópia de segurança antes (26 s a 52 s). Instalação maior ou máquina sem cache leva mais.
- Antes: leia o [`CHANGELOG.md`](../CHANGELOG.md). Depois: confira `/api/health`, a versão do banco e uma tela que a versão mudou ([`atualizacao.md`](atualizacao.md)).
- Frequência: servidor exposto na internet deve atualizar com frequência. O projeto não fixa um prazo.

### Monitoramento mínimo

- Verifique `https://app.empresa.com.br/api/health` a cada poucos minutos. Resposta esperada: 200 com `{"ok":true,"db":"up",...}`.
- 503 quer dizer que o banco ou a configuração falhou ([`instalacao.md`](instalacao.md), "Problemas comuns").
- Verifique também o espaço em disco e se existe uma cópia de segurança de hoje ou de ontem.
- Reinício da máquina: a pilha sobe sozinha (`restart: unless-stopped`, Docker habilitado). Isso foi lido no arquivo de configuração, e o reinício da máquina não foi testado.

### Dados pessoais (LGPD)

- O **operador** é a empresa que opera a instalação e responde pelos dados perante a LGPD. Defina quem é antes de instalar.
- Os dados do operador (razão social, CNPJ, cidade, contato, suboperadores e local dos dados) ficam no `.env`, nas variáveis `INSTALACAO_OPERADOR_*`, `INSTALACAO_SUBOPERADORES` e `INSTALACAO_LOCAL_DADOS`. Eles aparecem nos Termos de Serviço e na política de privacidade.
- Sem esses valores, o sistema recusa o aceite dos Termos, e o primeiro administrador não consegue entrar.
- Detalhes: [`configuracao.md`](configuracao.md), seção 5.

## O que o projeto não testou

- Acesso de outro computador da rede e de celular real, com ou sem câmera.
- Envio de e-mail por SMTP real.
- Cópia de segurança agendada pelo `cron`.
- Reinício da máquina.
- Consulta de CNPJ.
- Carga com muitos usuários ao mesmo tempo: o ensaio não mediu.
