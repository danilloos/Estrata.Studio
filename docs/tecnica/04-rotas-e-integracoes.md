# Rotas e integrações do PaviTrack.Studio

Este documento lista as rotas de servidor, as Server Actions por assunto, as tarefas automáticas, a fila sem internet e as integrações externas. Para a visão geral do sistema, leia [Arquitetura](../arquitetura.md).

## Rotas de servidor

O projeto tem 23 arquivos `route.ts` em `app/app/`. O middleware (`app/middleware.ts`) não exige sessão em `/api/*`. Ele só bloqueia a sessão expirada por inatividade. Por isso cada rota confere o usuário no próprio código.

Mecanismos comuns, citados na tabela:

- Limite por usuário: `estourouLimite`, em `app/lib/rate-limit.ts`. O contador fica na memória do processo.
- Origem: `recusarOrigemInvalida`, em `app/lib/http/origem.ts`. Um POST só passa se vier do mesmo site.
- Leitura sob RLS: a rota usa o cliente do usuário, e o banco filtra as linhas.

| Método e rota | Quem pode chamar, segundo o código | Arquivo |
|---|---|---|
| GET `/aceite/politica` | Usuário com sessão. Responde 307 para a política do cliente | `app/app/aceite/politica/route.ts` |
| GET `/c/[codigo]/privacidade` | Qualquer pessoa (o middleware libera `/c/*`). Responde 307 para a política | `app/app/c/[codigo]/privacidade/route.ts` |
| GET `/api/arquivos/publico/[...path]` | Qualquer pessoa. Serve só o prefixo `tenant-logos` e só imagem raster | `app/app/api/arquivos/publico/[...path]/route.ts` |
| GET `/api/brasilapi/cep/[cep]` | Usuário com sessão (401 sem sessão). Limite de 30 por minuto | `app/app/api/brasilapi/cep/[cep]/route.ts` |
| GET `/api/brasilapi/cnpj/[cnpj]` | Usuário com sessão (401 sem sessão) | `app/app/api/brasilapi/cnpj/[cnpj]/route.ts` |
| GET `/api/fichas/[id]/export` | Usuário com sessão, obra ativa ou perfil só de laboratório, `podeVerFichas`. O PDF pede o laudo assinado. Limite de 10 por minuto | `app/app/api/fichas/[id]/export/route.ts` |
| GET `/api/health` | Qualquer pessoa. Cache de 15 s. Chama `health_ping()` | `app/app/api/health/route.ts` |
| GET `/api/jazidas/export` | Usuário com sessão. Leitura sob RLS. Limite de 10 por minuto | `app/app/api/jazidas/export/route.ts` |
| GET `/api/malha/[projetoId]/export` | Usuário com sessão. Leitura sob RLS. Limite de 10 por minuto | `app/app/api/malha/[projetoId]/export/route.ts` |
| POST `/api/malha/[projetoId]/importar` | Usuário com `autorizarConcessao` e checagem de origem | `app/app/api/malha/[projetoId]/importar/route.ts` |
| POST `/api/malha/[projetoId]/importar-obras` | Usuário com `autorizarConcessao` e checagem de origem | `app/app/api/malha/[projetoId]/importar-obras/route.ts` |
| POST `/api/malha/[projetoId]/reimport` | Usuário com `autorizarConcessao` e checagem de origem | `app/app/api/malha/[projetoId]/reimport/route.ts` |
| POST `/api/mapas/resolver-coordenadas` | Usuário com sessão, checagem de origem, limite de 20 por minuto | `app/app/api/mapas/resolver-coordenadas/route.ts` |
| POST `/api/movel/entrar` | Qualquer pessoa, com a checagem de origem e os limites do login do site. Devolve o token de sessão no corpo, sem cookie | `app/app/api/movel/entrar/route.ts` |
| POST `/api/movel/sair` | Quem manda o token em `Authorization: Bearer`. Encerra essa sessão | `app/app/api/movel/sair/route.ts` |
| GET `/api/movel/pacote` | Usuário com o token em `Authorization: Bearer` e política aceita. Leitura sob RLS. Traz também as obras em que a pessoa preenche ficha de ensaio, com limites, traços e equipamentos. Limite de 120 por minuto | `app/app/api/movel/pacote/route.ts` |
| POST `/api/movel/sync` | Token e política aceita, como o pacote. Grava uma janela, um testemunho, a conclusão de um testemunho ou uma ficha de ensaio, sob a RLS do usuário. Corpo de até 128 KB | `app/app/api/movel/sync/route.ts` |
| POST `/api/movel/foto` | Token e política aceita, como o pacote. Guarda uma foto de um registro que a pessoa pode gravar. Só imagem, com o limite de tamanho dos anexos do site | `app/app/api/movel/foto/route.ts` |
| GET `/api/rotinas` | Qualquer pessoa. Devolve só ok, parada ou com_falha. Cache de 60 s | `app/app/api/rotinas/route.ts` |
| GET `/api/sondagens/[id]/laudo` | Usuário com sessão e `podeVerRelatoriosConcessao`. Limite de 10 por minuto | `app/app/api/sondagens/[id]/laudo/route.ts` |
| GET `/api/sondagens/[id]/resumo` | Usuário com sessão. Leitura sob RLS. Limite de 120 por minuto | `app/app/api/sondagens/[id]/resumo/route.ts` |
| POST `/api/sync` | Usuário com sessão, checagem de origem, limite de 120 por minuto, corpo de até 1 MiB, obra ativa e `user_has_obra` | `app/app/api/sync/route.ts` |
| POST `/api/sync/saida-fotos` | Usuário com sessão, origem e limite de 120 por minuto. A permissão fica em `app/lib/carga/sync.ts` | `app/app/api/sync/saida-fotos/route.ts` |
| POST `/api/sync/descarga-fotos` | Usuário com sessão, origem e limite de 120 por minuto. A permissão fica em `app/lib/descarga/sync.ts` | `app/app/api/sync/descarga-fotos/route.ts` |
| GET `/api/versao` | Qualquer pessoa. Não usa o banco. Devolve o número da versão | `app/app/api/versao/route.ts` |

`autorizarConcessao` (`app/lib/malha/_autorizacao.ts`) chama `autorizar` e `podeAdministrar`. Depois confere que a concessão é do mesmo cliente.

As rotas `/api/movel/*` atendem o aplicativo de campo e não usam cookie. `app/lib/campo/sessao_movel.ts` confere o token e entrega o cliente de dados desse usuário a `createServerClient()`, só dentro do pedido. Assim as políticas de RLS e as funções de permissão do site valem sem mudança.

O envio do campo pode ser repetido: o id do registro e o da foto nascem no aparelho, e reenviar devolve o que já foi gravado. A ordem é registro, fotos e, no testemunho, conclusão. Recusa definitiva volta com 400, 403 ou 409 `stale`. Com 401, 409 `aguardando` (falta chegar o registro ou a foto da pista), 429 ou 503, o aplicativo guarda o registro e tenta depois.

A rota `/api/sync` grava por funções SQL com `security invoker`. Assim as políticas de RLS valem para a operação. As operações de saída e de descarga chamam `podeRegistrarSaida` e `podeApontar`.

## Server Actions

O projeto tem 79 arquivos com `"use server"`. Eles exportam 269 funções assíncronas. Uma delas, `validateUpload` em `app/app/(operacao)/nfe/actions.ts`, é função auxiliar.

As funções de permissão ficam em `app/lib/auth.ts`: `autorizar`, `podeAdministrar`, `podeAdministrarCliente`, `podeEscrever`, `requireUser`, `requireActiveObra` e `resolveUserContext`. As funções `pode...` por assunto saem do mesmo arquivo ou do módulo do assunto. O número entre parênteses é a quantidade de funções exportadas no arquivo.

### Administração do cliente, da concessão e da obra

15 arquivos, 54 funções exportadas.

- `app/app/(admin)/admin/sondagens/cota-malha/actions.ts` (3)
- `app/app/(admin)/admin/sondagens/unidades/actions.ts` (5)
- `app/lib/admin/lote/actions.ts` (2)
- `app/lib/admin/lote/faixa_actions.ts` (2)
- `app/lib/admin/obra/actions.ts` (10)
- `app/lib/admin/obra/faixa_actions.ts` (2)
- `app/lib/admin/obra/segmento_actions.ts` (2)
- `app/lib/admin/obra/tipo_actions.ts` (3)
- `app/lib/admin/projeto/actions.ts` (1)
- `app/lib/admin/superficie/actions.ts` (1)
- `app/lib/admin/tenant/actions.ts` (3)
- `app/lib/admin/trecho/actions.ts` (6)
- `app/lib/admin/usuario/actions.ts` (9)
- `app/lib/cadastro/eixo/actions.ts` (1)
- `app/lib/cadastro/greide/actions.ts` (4)

Cada ação chama `autorizar` e depois `podeAdministrar`. A ação de superfície e parte da de cliente usam `podeAdministrarCliente`. Nos arquivos de unidades e de cota da malha, funções de guarda internas (`guarda`, `preparar`) repetem essa checagem.

### Plataforma e catálogo global

3 arquivos, 9 funções exportadas.

- `app/lib/insumo/actions.ts` (4)
- `app/lib/platform/actions.ts` (3)
- `app/lib/platform/master.ts` (2)

As ações de plataforma chamam funções do banco que conferem o administrador da plataforma (erro 42501). O arquivo `lib/insumo/actions.ts` tem um `autorizar` próprio que exige administrador da plataforma.

### Conta, login, privacidade e perfil

8 arquivos, 17 funções exportadas.

- `app/lib/conta/actions.ts` (3)
- `app/lib/lgpd/actions.ts` (2)
- `app/lib/lgpd/politica_actions.ts` (1)
- `app/lib/logout.ts` (2)
- `app/lib/neon/auth-actions.ts` (5)
- `app/lib/obra/actions.ts` (2)
- `app/lib/obra/entrar_form.ts` (1)
- `app/lib/perfil/actions.ts` (1)

Login e recuperação de senha são públicos por desenho e têm limite de tentativas. As demais chamam `requireUser`. A política de privacidade do cliente exige `autorizar` e `podeAdministrar`. A troca de obra ativa confere a lista de obras acessíveis.

### Usina, lote, carga, descarga e aplicação

22 arquivos, 56 funções exportadas.

- `app/app/(operacao)/aplicacoes/actions.ts` (2)
- `app/app/(operacao)/campo/actions.ts` (1)
- `app/app/(operacao)/empreiteiras/actions.ts` (2)
- `app/app/(operacao)/fornecedores/actions.ts` (2)
- `app/app/(operacao)/fresagem/actions.ts` (2)
- `app/app/(operacao)/lotes/[id]/actions_ficha.ts` (1)
- `app/app/(operacao)/lotes/[id]/actions.ts` (1)
- `app/app/(operacao)/nfe/actions.ts` (4)
- `app/app/(operacao)/producao/actions.ts` (1)
- `app/app/(operacao)/producao/[periodoId]/actions.ts` (2)
- `app/app/(operacao)/rap/actions.ts` (4)
- `app/app/(operacao)/rap/transferencias/actions.ts` (1)
- `app/app/(operacao)/usinas/actions.ts` (3)
- `app/app/(operacao)/usinas/[id]/actions.ts` (4)
- `app/lib/cancelamento/actions.ts` (1)
- `app/lib/caminhao/actions.ts` (3)
- `app/lib/densidade/actions.ts` (1)
- `app/lib/carga/actions.ts` (5)
- `app/lib/descarga/actions.ts` (10)
- `app/lib/empreiteira/habilitacao_actions.ts` (3)
- `app/lib/lote/ciclo/actions.ts` (3)
- `app/lib/usina/actions.ts` (3)

Cada arquivo usa uma função própria: `podeGerirUsina`, `podeAbrirLote`, `podeReabrirLote`, `podeRegistrarSaida`, `podeApontar`, `podeConferirDescarga`, `podeFecharAplicacao`, `podeGerirAplicacao`, `podeCadastrarCaminhao`, `podeHabilitarEmpreiteira`, `podeReabrirPeriodo`. Os demais usam `podeEscrever` com `requireActiveObra`.

### Ligante

1 arquivo, 12 funções exportadas.

- `app/app/(operacao)/ligantes/actions.ts` (13)

Funções `podeGerirLigante`, `podeReceberLigante` e `podeMarcarLigante`, com `requireUser`.

Nota fiscal por arquivo (`app/app/(operacao)/nfe/actions.ts`): `analisarArquivoNfeAction` lê um arquivo XML ou PDF sem gravar nada e devolve a linha de conferência; `gravarArquivoNfeAction` grava a nota (ação `criar`) ou completa a existente (ação `completar`) e guarda o arquivo original. As duas exigem `podeEscrever(obra)`, recebem um arquivo por chamada (até 8 MB; XML até 1 MB) e a obra vem do cookie. A gravação reenvia o mesmo arquivo com o resumo `sha256` da conferência; arquivo diferente é recusado. A leitura do PDF (`pdfjs-dist`) roda numa thread à parte com limite de tempo (`app/lib/nfe/arquivo/leitura_worker.ts`). O banco grava a nota e os itens pela função `nota_fiscal_gravar_arquivo`; o original vai para a pasta `nfe-anexos` do armazenamento S3 e para a tabela `anexo`. A tela é `/nfe/importar`.

### Fichas, ensaios, laboratório, estudos e plano de controle

17 arquivos, 53 funções exportadas.

- `app/app/(admin)/admin/plano-controle/actions.ts` (11)
- `app/app/(operacao)/dimensionamento/actions.ts` (2)
- `app/app/(operacao)/ensaios/actions.ts` (1)
- `app/app/(operacao)/ensaios_campo/actions.ts` (1)
- `app/app/(operacao)/equipamentos/actions.ts` (2)
- `app/app/(operacao)/estudos/concreto/actions.ts` (2)
- `app/app/(operacao)/estudos/dosagem/actions.ts` (4)
- `app/app/(operacao)/estudos/solo/actions.ts` (2)
- `app/app/(operacao)/fichas/actions.ts` (5)
- `app/app/(operacao)/fichas/[id]/grade/actions.ts` (3)
- `app/app/(operacao)/fichas/nova/actions.ts` (3)
- `app/app/(operacao)/laboratorios/actions.ts` (5)
- `app/app/(operacao)/usina-ensaios/actions.ts` (1)
- `app/lib/auditoria/actions.ts` (1)
- `app/lib/concreto/actions.ts` (6)
- `app/lib/pavimento/catalogo_actions.ts` (2)
- `app/lib/plano_controle/actions.ts` (2)

Fichas usam `podePreencherFicha`, `podeTransitarFicha` e `podeLigarEquipamentoLote`. Concreto usa `podeCancelarMoldagem`. Dosagem usa `podeAprovarDosagem`. Os demais usam `podeEscrever`. As ações de plano de controle, catálogo de pavimento e auditoria só chamam `requireUser` e deixam a decisão para as políticas de acesso do banco.

### Jazida, sondagem e testemunho

11 arquivos, 45 funções exportadas.

- `app/app/(operacao)/jazidas/actions.ts` (6)
- `app/app/(operacao)/jazidas/amostragem_actions.ts` (3)
- `app/app/(operacao)/jazidas/ciclo_actions.ts` (7)
- `app/app/(operacao)/jazidas/ficha_campo_actions.ts` (1)
- `app/app/(operacao)/recebimento/actions.ts` (3)
- `app/app/(operacao)/sondagens/actions.ts` (10)
- `app/app/(operacao)/sondagens/anexo_actions.ts` (3)
- `app/app/(operacao)/sondagens/importar_actions.ts` (2)
- `app/app/(operacao)/sondagens/testemunho_actions.ts` (5)
- `app/app/(operacao)/sondagens/testemunho/envios/actions.ts` (3)
- `app/app/(operacao)/sondagens/testemunho/etiquetas/actions.ts` (2)

Usam `podeEscrever`, `podeEscreverSondagem`, `podeEscreverConcessao`, `podeReabrirTestemunho`, `podeReceberRemessa`, `podeCancelarRemessa` e `podeAnularCodigoTestemunho`.

### Não conformidade e tarefas

4 arquivos, 26 funções exportadas.

- `app/app/(operacao)/lotes/[id]/actions_nc.ts` (1)
- `app/app/(operacao)/minhas-tarefas/actions.ts` (9)
- `app/app/(operacao)/nc/actions.ts` (13)
- `app/lib/tarefa/actions.ts` (3)

Usam `podeGerirNc`, `podeMoverNc`, `podeContestarNc` e `podeEscrever`, com `requireActiveObra`.

## Tarefas automáticas

O arquivo `app/instrumentation.ts` inicia cinco rotinas quando o servidor sobe em Node. A purga de fotos corre só na partida: tenta a cada 5 minutos, por até 2 horas. As outras quatro correm na partida e a cada hora.

| Rotina | O que faz | Arquivo |
|---|---|---|
| Purga de fotos originais | Apaga do armazenamento as fotos originais da fila de purga | `app/lib/lgpd/purga_fotos.ts` |
| Limpeza da proteção de acesso | Limpa as tabelas de espera de login. O banco garante no máximo uma execução a cada 23 horas | `app/lib/neon/limpeza-protecao.ts` |
| Prazo de guarda das cargas | Apaga localização e contato do motorista das cargas que passaram do prazo do cliente. O banco garante no máximo uma volta a cada 23 horas | `app/lib/lgpd/guarda_carga_rotina.ts` |
| Aviso de prazo de não conformidade | Envia e-mail de prazo | `app/lib/tarefa/nc/aviso_prazo.ts` |
| Resumo semanal de não conformidades | Envia e-mail semanal | `app/lib/tarefa/nc/resumo_semanal.ts` |

A rota `/api/rotinas` chama a função SQL `rotinas_situacao()`. Ela responde 200 se todas as rotinas estão em dia e 503 se alguma parou ou falhou.

Os fluxos de `.github/workflows/` são seis:

| Arquivo | Quando roda | O que faz |
|---|---|---|
| `verificacao.yml` | Em pull request e em push na `main` | Tipos e testes, app móvel, build, suíte de acesso (RLS), login, auditoria e roteiro de telas |
| `imagem-producao.yml` | Em push na `main` que muda `app/**` | Monta a imagem de produção e a publica no registro do GitHub. Exige a variável `IMAGEM_APP_URL` |
| `banco-producao.yml` | Só à mão, no ambiente `producao` | Confere ou aplica migrations, com ponto de restauração antes |
| `copia-diaria.yml` | Todo dia às 04h23 UTC | Cópia cifrada do banco, só de leitura. Fica desligada até os segredos existirem |
| `espelhar-imagens.yml` | Dia 1 de cada mês, 05h17 UTC | Espelha imagens de base para o registro do GitHub, com `.github/scripts/imagem-espelho.sh` |
| `vigia-rotinas.yml` | Todo dia às 13h41 UTC | Lê `/api/rotinas` e abre ou fecha uma issue. Fica desligado até a variável `VIGIA_URL` existir. Com a variável `COPIA_ARQUIVOS_ULTIMA`, confere também a cópia das fotos |

O arquivo `render.yaml` define `/api/health` como teste de saúde do serviço web.

## Fila sem internet

O app guarda operações de campo no navegador quando não há rede e as envia depois. O código fica em `app/lib/offline/`.

- O banco local é um IndexedDB chamado `pavicycle-offline`, versão 1, com o repositório `queue` (`app/lib/offline/db.ts`).
- A fila é FIFO. `app/lib/offline/sync.ts` envia uma operação por POST em `/api/sync`, só com rede.
- O erro 401 ou 5xx para o envio. O erro permanente fica visível na tela.
- O gancho `app/lib/offline/useOfflineQueue.ts` tenta de novo ao voltar a rede, ao voltar à aba e a cada 60 s.
- Os tipos de operação estão em `app/lib/offline/protocol.ts`: `ensaio_campo_create`, `aplicacao_create`, `lote_status_update`, `periodo_status_update`, `ponto_coleta_create`, `saida_create` e `descarga_create`.
- Cada operação leva a hora em que foi registrada no aparelho (`registradoEm`). O servidor a repassa ao banco no cabeçalho `X-Registrado-Em`. Em obra pausada ou encerrada, só entra o que foi registrado antes da parada, com marca em `lancamento_atrasado`; o resto é recusado e fica na fila.
- Saída e descarga têm um segundo passo, com as fotos, em `/api/sync/saida-fotos` e `/api/sync/descarga-fotos`.
- O service worker `app/public/sw.js` guarda arquivos estáticos e navegações. Sem rede, mostra `app/public/offline.html`. Ele nunca intercepta `/api/*` nem POST.

O app Android fica em `movel/`. O protocolo de envio está em `app/lib/campo/protocolo.ts`, e a gravação no servidor em `app/lib/campo/envio.ts`. O aplicativo guarda os registros no aparelho e os envia em ordem, com `movel/src/fila.ts`. Hoje ele envia a janela de pavimento, o testemunho e as fotos deles, já com a estampa.

## Integrações externas

| Serviço | Finalidade e dados enviados | Se cair | Arquivo |
|---|---|---|---|
| BrasilAPI | Consulta de CNPJ e CEP. Envia só os dígitos | A rota devolve erro. Há limite de 10 s e cache de 24 h | `app/lib/brasilapi/client.ts` |
| Google Maps (links curtos) | Resolve link curto em coordenadas. Envia a URL | A rota devolve "Falha ao resolver o link". Só hosts da lista permitida | `app/app/api/mapas/resolver-coordenadas/route.ts` |
| MapTiler | Estilo e peças do mapa no navegador. A chave é pública | O mapa não carrega | `app/lib/maptiler.ts` |
| Resend ou SMTP | Envio de e-mail. Envia destinatário, assunto e texto | A função devolve `false`. Sem motor configurado, ela não envia | `app/lib/notifications/enviar.ts`, `app/lib/notifications/smtp.ts` |
| Armazenamento S3 (R2) | Fotos, anexos e logos. A chave carrega o prefixo do cliente | O envio e a leitura de arquivos falham | `app/lib/neon/storage.ts` |
| SharePoint (Microsoft Graph) | Armazenamento só para clientes listados em `STORAGE_SHAREPOINT_TENANTS`. O token fica cifrado em `sp_credencial` | O envio e a leitura de arquivos desses clientes falham | `app/lib/neon/storage_sharepoint.ts` |
| Login (Neon Auth ou servidor próprio) | Sessão do usuário. Cookies `pc_session` e `pc_jwt` | Ninguém entra | `app/lib/neon/auth-client.ts` |
| Data API (PostgREST) | Leitura e escrita sob RLS, com o JWT do usuário | O app não lê nem grava dados | `app/lib/supabase-server.ts` |
| Postgres direto (dono do banco) | Operações privilegiadas pelo `createAdminClient` | Essas operações falham | `app/lib/supabase-admin.ts` |
| Sentry | Relatório de erros. Sem DSN, não faz nada | O app segue sem o relatório | `app/lib/sentry.ts` |

A política de segurança de conteúdo (CSP) está em `app/lib/csp.ts`. Variáveis de ambiente estão em [Configuração](../configuracao.md).

> **Revisão do responsável:** confirmar qual motor de e-mail, qual armazenamento e qual serviço de login cada instalação usa. O código aceita mais de uma opção.
