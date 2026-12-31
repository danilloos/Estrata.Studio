# Arquitetura do PaviTrack.Studio

Este documento descreve como o PaviTrack.Studio é construído. Ele segue o código atual. O resumo curto da arquitetura está em [`../arquitetura.md`](../arquitetura.md). Este texto não repete esse resumo: ele detalha o que o código prova.

## Resumo do documento existente

O arquivo [`../arquitetura.md`](../arquitetura.md) traz a visão geral em dois desenhos de texto, a regra de pastas, a hierarquia cliente, concessão e obra, e a norma de módulos. Ele também descreve a hospedagem. Os módulos de produto separados (`lib/nucleo`, `lib/exec`, `lib/plan`) e a tabela `tenant_modulo` aparecem lá como "a implementar". O código atual segue essa leitura: as pastas de assunto ficam direto em `app/lib/`.

## Metas de qualidade e restrições

| Meta ou restrição | Como o código a atende | Arquivo |
|---|---|---|
| Isolamento entre clientes | Cada requisição chega ao banco com o JWT do usuário. A política RLS decide o acesso | `app/lib/supabase-server.ts`, `db/migrations/0001_base.sql` |
| Trabalho sem internet | Fila local no aparelho, envio em ordem, operações idempotentes | `app/lib/offline/`, `app/app/api/sync/route.ts` |
| Cálculo auditável | Fórmulas em catálogo de dados, avaliadas por um parser próprio | `app/lib/domain/ficha_catalogo/_safe_eval.ts` |
| Regra de negócio no banco | Retenção de carga, trava de ficha e conta de ligante vivem em SQL | `db/migrations/` |
| Sem Realtime e sem função de borda | Só HTTP e Postgres. Operação privilegiada usa conexão direta do dono | `app/lib/supabase-admin.ts` |
| Dois modos de instalação | Serviço gerenciado ou servidor próprio, com o mesmo aplicativo | `deploy/servidor-proprio/docker-compose.yml`, `render.yaml` |
| Sessão curta e sem segredo no navegador | Cookie `httpOnly`, JWT de cerca de 15 minutos, CSP com nonce | `app/middleware.ts`, `app/lib/csp.ts` |
| Acessibilidade de movimento | Animação respeita a preferência do sistema | `app/components/shell/movimento.ts` |

A versão mínima de Node é 24 (campo `engines` em `app/package.json`). A licença é Apache-2.0.

## Contexto do sistema

```mermaid
flowchart LR
    U["Usuário (navegador PWA)"] -->|usa| S["PaviTrack.Studio"]
    C["App de campo (movel/)"] -->|"envia janela, testemunho e fotos"| S
    S -->|lê e grava| B[("Postgres + PostGIS")]
    S -->|autentica em| L["Login (Better Auth)"]
    S -->|guarda fotos em| A["Armazenamento S3"]
    S -->|envia e-mail por| M["Resend ou SMTP"]
    S -->|consulta CNPJ e CEP| R["BrasilAPI"]
    S -->|reporta erros a| E["Sentry"]
```

Notas sobre o desenho:

- A BrasilAPI é opcional. O cliente fica em `app/lib/brasilapi/client.ts`.
- O Sentry é opcional. A configuração fica em `app/sentry.server.config.ts` e `app/lib/sentry.ts`.
- O app de campo fica em `movel/` e usa o protocolo puro de `app/lib/campo/protocolo.ts`. Hoje ele tem entrada, preparo do turno e registro da janela de pavimento e do testemunho, com fotos.

## Contêineres: serviço gerenciado

```mermaid
flowchart LR
    N["Navegador"] -->|HTTPS| W["Next.js (app/Dockerfile.prod)"]
    W -->|"JWT na Data API"| D["Data API (PostgREST)"]
    D -->|aplica RLS em| P[("Postgres 17")]
    W -->|"conexão do dono (adminSql)"| P
    W -->|valida sessão em| L["Better Auth gerenciado"]
    W -->|"assina e lê objetos"| O["Armazenamento S3"]
    W -->|envia| E["Resend"]
```

O aplicativo é um serviço web só. A verificação de saúde é `GET /api/health` (`app/app/api/health/route.ts`). O arquivo `render.yaml` descreve a hospedagem de exemplo.

## Contêineres: servidor próprio

```mermaid
flowchart LR
    N["Navegador"] -->|HTTPS| X["proxy Caddy"]
    X -->|encaminha| W["app (Next.js)"]
    W -->|chama| R["rest (PostgREST)"]
    R -->|aplica RLS em| P[("db (PostGIS 17)")]
    W -->|autentica em| A["auth (Better Auth)"]
    A -->|grava usuários em| P
    A -->|"JWKS em volume"| R
    W -->|assina links em| F["arquivos (SeaweedFS)"]
    W -->|envia e-mail por| K["SMTP (Mailpit em teste)"]
```

O arquivo `deploy/servidor-proprio/docker-compose.yml` define os serviços. Três deles rodam uma vez e saem: `migrar`, `migrar_login` e `arquivos_init`. O serviço `auth` grava o JWKS em volume compartilhado e avisa o PostgREST com `NOTIFY pgrst`. As tabelas de login ficam em `auth/migracoes/`. O Caddy remove o cabeçalho `CF-Connecting-IP` do cliente (`deploy/servidor-proprio/Caddyfile`). O roteiro de instalação está em [`../../deploy/servidor-proprio/README.md`](../../deploy/servidor-proprio/README.md).

## Mapa de componentes por pasta

| Pasta | Responsabilidade | Exemplos |
|---|---|---|
| `app/app/(operacao)` | Telas da obra: usina, pista, laboratório, acervo | `fichas/`, `saidas/` |
| `app/app/(concessao)` | Telas da concessão | rotas da concessão |
| `app/app/(admin)` | Administração do cliente e da plataforma | `admin/` |
| `app/app/(auth)` | Entrada, recuperação de senha | `login/` |
| `app/app/api` | Route handlers: saúde, sincronia, arquivos | `api/sync/route.ts` |
| `app/components/ui` | Peças sem regra de negócio | botões, tabelas |
| `app/components/shell` | Moldura, menu, tema e movimento | `movimento.ts`, `AcentoDoCliente.tsx` |
| `app/lib/domain` | Cálculo puro: normas, fórmulas, catálogos | `ficha_catalogo/`, `ligante/conta.ts` |
| `app/lib/<assunto>` | Vertical por assunto: actions, queries, schema, status | `ficha/`, `carga/`, `testemunho/` |
| `app/lib/neon` | Sessão, login, tentativas, armazenamento | `session.ts`, `storage.ts` |
| `app/lib/offline` | Fila local e sincronia | `queue.ts`, `sync.ts` |
| `app/lib/db` | Erro do banco, paginação | `erro.ts` |
| `app/lib/instalacao` | Dados da instalação por variável de ambiente | `config.ts`, `servicos.ts` |
| `app/lib/notifications` | E-mail: moldura, envio, SMTP | `enviar.ts`, `smtp.ts` |
| `db/migrations` | Esquema, funções e políticas RLS | `0001_base.sql` |
| `auth/` | Serviço de login do servidor próprio | `auth/Dockerfile` |
| `movel/` | App de campo para Android | `movel/App.tsx` |
| `deploy/` | Instalação em servidor próprio e hospedagem | `servidor-proprio/` |

A regra de dependência é a de [`../arquitetura.md`](../arquitetura.md): `app/` importa `components/`, e `components/` importa `lib/`. O código segue essa direção nos arquivos consultados. Não achei teste automático dessa direção.

Peças de plataforma em `app/lib`:

- `app/lib/auth.ts`: `autorizar`, `podeAdministrar`, `resolveUserContext`.
- `app/lib/supabase-server.ts`: cliente do banco com JWT do usuário. O nome ficou por motivo de compatibilidade (`docs/decisoes.md`).
- `app/lib/supabase-admin.ts`: conexão do dono, no máximo 5 conexões, sem instrução preparada.
- `app/lib/neon/storage.ts`: arquivos S3 por `aws4fetch`, com trava de caminho por cliente.

## Pilha tecnológica

Versões lidas de `app/package-lock.json`, `auth/package-lock.json` e `movel/package-lock.json`. O intervalo declarado está em cada `package.json`.

| Camada | Pacote | Versão |
|---|---|---|
| Aplicativo | next | 16.5.1 |
| Aplicativo | react, react-dom | 19.3.1 |
| Aplicativo | typescript | 7.0.2 |
| Aplicativo | zod | 4.6.7 |
| Aplicativo | tailwindcss | 4.3.5 |
| Aplicativo | react-hook-form | 7.93.0 |
| Aplicativo | recharts | 3.11.3 |
| Aplicativo | maplibre-gl | 6.22.0 |
| Aplicativo | framer-motion | 15.0.2 |
| Banco e dados | @neondatabase/postgrest-js | 0.2.0-beta |
| Banco e dados | postgres (driver) | 3.4.9 |
| Sessão | jose | 6.3.1 |
| Arquivos | aws4fetch | 1.0.20 |
| E-mail | nodemailer | 10.6.6 |
| Logs e erros | pino | 10.4.0 |
| Logs e erros | @sentry/nextjs | 11.26.0 |
| Relatórios | exceljs | 4.4.0 |
| Relatórios | @react-pdf/renderer | 4.9.2 |
| Relatórios | xlsx (cópia local em `app/vendor/`) | 0.20.3 |
| Testes | vitest | 5.1.2 |
| Login (`auth/`) | better-auth | 1.7.30 |
| Login (`auth/`) | pg | 8.23.1 |
| Campo (`movel/`) | react-native | 0.88.2 |
| Campo (`movel/`) | react | 19.3.0 |
| Campo (`movel/`) | com.google.zxing:core (leitura do QR, em `movel/android/app/build.gradle`) | 3.5.4 |

Imagens do servidor próprio (`deploy/servidor-proprio/docker-compose.yml`): Caddy 2.11.9, PostgREST v16.8, `postgis/postgis:17-3.5`, SeaweedFS 4.57 e Mailpit v1.35.0. O aplicativo e o login usam `node:24-alpine`.

A pasta do app de campo se chama `movel/`, e o pacote se chama `pavitrack-campo`. Não existe pasta `campo/`.

## Sequência: entrada no sistema

```mermaid
sequenceDiagram
    participant U as Usuário
    participant A as Next.js (entrarAction)
    participant T as Banco (registrar_tentativa)
    participant L as Login (Better Auth)
    U->>A: envia e-mail e senha
    A->>T: confere bloqueio por conta e local
    T-->>A: libera ou bloqueia
    A->>L: pede a sessão
    L-->>A: devolve sessão e JWT
    A-->>U: grava cookies pc_session e pc_jwt
    U->>A: abre uma página
    A->>A: middleware renova o JWT se faltar menos de 60 s
```

Pontos do código:

- `entrarAction` fica em `app/lib/neon/auth-actions.ts`. Ela chama `tentativaBloqueada` antes de pedir a sessão.
- O cookie `pc_session` dura 7 dias. O `pc_jwt` dura cerca de 15 minutos. O `app/middleware.ts` renova o JWT quando faltam menos de 60 segundos.
- A verificação do JWT usa o JWKS e a biblioteca `jose` (`app/lib/neon/session.ts`).
- A sessão expira após 1 hora sem atividade (`app/lib/session-timeout.ts`, cookie `pavicycle_last_seen`).
- Rota fora da lista `PUBLIC_PATHS` do middleware exige sessão. Se o login estiver fora do ar, a página responde 503 (`app/lib/neon/pagina-indisponivel.ts`).

## Sequência: registro sem internet e envio da fila

```mermaid
sequenceDiagram
    participant U as Usuário
    participant F as Fila local (IndexedDB)
    participant S as sync.ts
    participant R as POST /api/sync
    participant D as Banco (RPC)
    U->>F: grava operação com UUID do cliente
    S->>F: lê a próxima operação pendente
    S->>R: envia uma operação
    R->>R: confere origem, sessão, limite e corpo
    R->>D: chama a função idempotente
    D-->>R: confirma
    R-->>S: responde com serverNow
    S->>F: remove a operação enviada
```

Pontos do código:

- O banco local se chama `pavicycle-offline` (`app/lib/offline/db.ts`). Os tipos de operação estão em `OFFLINE_OP_KINDS` (`app/lib/offline/protocol.ts`): `ensaio_campo_create`, `aplicacao_create`, `lote_status_update`, `periodo_status_update`, `ponto_coleta_create`, `saida_create` e `descarga_create`.
- O UUID nasce no aparelho (`app/lib/offline/queue.ts`). Por isso reenviar a mesma operação não duplica o registro.
- O envio é em ordem, uma operação por requisição (`app/lib/offline/sync.ts`). Resposta 401 e erro 5xx ou de rede param a fila. Código de erro permanente marca a operação como falha. Operação de outra obra ou de outro usuário fica pendente (`app/lib/offline/origem.ts`).
- A rota confere a origem (`app/lib/http/origem.ts`), a sessão, o limite de 120 requisições por 60 segundos e o corpo máximo de 1 MiB. Depois valida com `SYNC_BODY_SCHEMA`, confere o cookie de obra com `user_has_obra` e despacha por tipo (`app/app/api/sync/route.ts`).
- Toda resposta traz `serverNow`. O aparelho guarda a diferença de relógio em `pavicycle.clock.offset` (`app/lib/offline/clock.ts`).
- As fotos seguem em segundo passo: `app/app/api/sync/saida-fotos/` e `app/app/api/sync/descarga-fotos/`.
- A saída gravada sem internet passa por `app/lib/carga/sync.ts`, que chama a função SQL `fn_sync_saida`. Ela chama `fn_saida_gravar` com `p_offline` verdadeiro (`db/migrations/0001_base.sql`).
- O gatilho do envio está em `app/lib/offline/useOfflineQueue.ts`: volta da rede, volta da aba e intervalo de 60 segundos.

## Sequência: cálculo e validação de uma ficha de ensaio

```mermaid
sequenceDiagram
    participant U as Usuário
    participant G as updateFichaBodyAction
    participant C as calcularFicha
    participant B as Banco (RLS)
    participant Q as updateFichaStatus
    U->>G: salva a grade da ficha
    G->>G: confere papel, status e campos travados
    G->>C: recalcula as fórmulas no servidor
    C-->>G: devolve valores e limites
    G->>B: grava com controle de versão
    U->>Q: pede validar ou reprovar
    Q->>B: grava o novo status
```

Pontos do código:

- A action fica em `app/app/(operacao)/fichas/[id]/grade/actions.ts`. Ela confere `podePreencherFicha`, o status terminal, a variante da especificação (`getSpec`), os campos travados e o tamanho do registro. Depois monta o schema zod parcial e valida as faixas. A gravação usa versão otimista.
- O cálculo fica em `app/lib/ficha/calculo.ts`. Os campos `lim_*` entram por último na mescla. O catálogo tem 20 arquivos `FE*.ts` em `app/lib/domain/ficha_catalogo/`. As fórmulas rodam no parser de `_safe_eval.ts`, sem `eval`.
- A troca de status fica em `app/lib/ficha/queries.ts` (`updateFichaStatus`). As transições permitidas estão em `FICHA_TRANSICOES` (`app/lib/ficha/status.ts`).
- Validar exige papel validador (`ehValidadorFicha`), campos obrigatórios preenchidos e justificativa de ao menos 20 caracteres quando a regra pedir. A porta `validar_ficha` vem de `getGateEfetivo`.
- Ficha reprovada, ou validada com resultado "Não conforme", abre uma não conformidade automática por `criarNcAutomatica`.
- O banco reforça a regra: a política `ficha_write` e o gatilho `fn_ficha_trava_final` impedem mudança em ficha final (`db/migrations/0001_base.sql`).

## Conceitos transversais

### Erro do banco

`classificarErroBanco` (`app/lib/db/erro.ts`) classifica o erro pelo código SQLSTATE: política RLS (42501), duplicidade (23505), chave estrangeira (23503), restrição (23514), exclusão (23P01), credencial (28000), conflito de transação (40001), erros próprios `PM001` a `PM003` e função ausente (42883, PGRST202). Cada módulo escolhe a frase para o usuário. `mensagemErroBanco` entrega o texto padrão.

Quando o erro não traz código, a função cai para uma busca por trecho da mensagem. Código novo deve passar o erro inteiro, com o `code`, e não só a mensagem.

### Validação de entrada

O arquivo `app/lib/zod.ts` é o único ponto de importação do zod. Ele define mensagens em português e usa `.guid()` no lugar de `.uuid()`. O teste `app/lib/__tests__/zod_import_guard.test.ts` impede importação direta. A leitura de formulário fica em `app/lib/form/` e o resolver do React Hook Form em `app/lib/rhf/zodResolver.ts`.

### Registro de erros

O `pino` (`app/lib/logger.ts`) grava o log do servidor. A lista de campos ocultos fica em `app/lib/redact.ts` e vale também para o Sentry (`app/lib/sentry.ts`). Os arquivos `app/app/error.tsx` e `app/app/global-error.tsx` tratam erro de tela. Os arquivos `instrumentation*.ts` ligam o registro na partida do servidor.

### Cache e service worker

- O service worker é `app/public/sw.js`. Ele tem dois caches: `pavicycle-static-v1` e `pavicycle-nav-v1`. Navegação usa rede primeiro. Arquivo estático usa cache primeiro. Ele nunca intercepta `/api`, POST nem requisição RSC.
- As mensagens `LIMPAR_CACHE` e `GUARDAR_PAGINAS` controlam o cache. O registro acontece em `app/components/ui/ConnectivityPortal.tsx`.
- No servidor, `revalidatePath` aparece em 78 arquivos. O `cache()` do React evita consulta repetida na mesma requisição (`app/lib/auth.ts`). A consulta de CNPJ usa `unstable_cache` por 24 horas (`app/lib/brasilapi/client.ts`).
- O `next.config.mjs` define os cabeçalhos HTTP, incluindo resposta sem cache para `/sw.js`.

### Fuso e formatação

O fuso padrão é `America/Sao_Paulo` (`FUSO_PADRAO` em `app/lib/domain/format.ts`). O mesmo arquivo traz `hojeLocal` e os formatadores pt-BR. Antes de criar um formatador novo, procure ali. O SQL também usa esse fuso nas datas de negócio.

### Limite de tentativas

- Login: bloqueio por conta e local, gravado no banco. A espera cresce a cada falha (`app/lib/neon/espera-login.ts`, `app/lib/neon/tentativas.ts`). As chaves de conta e de IP são resumos HMAC com um segredo da instalação.
- Ações em memória: `app/lib/rate-limit.ts` limita por usuário.
- Sincronia: 120 requisições por 60 segundos em `app/app/api/sync/route.ts`.
- O IP do cliente vem de `ipDoCliente` (`app/lib/neon/tentativas.ts`), que lê `CF-Connecting-IP`. O teste `app/lib/neon/__tests__/caddy_ip.test.ts` protege o Caddyfile do servidor próprio.

### Movimento e tema do cliente

- `useMovimento` (`app/components/shell/movimento.ts`) usa `useReducedMotion` do framer-motion. A folha de estilo também corta animação em `prefers-reduced-motion` (`app/app/globals.css`).
- Cada cliente tem uma cor de acento. `paletaDoAcento` e `cssDoAcento` (`app/lib/theme/acento.ts`) geram variáveis CSS `--accent-*` com contraste mínimo de 4,8. A cor padrão é `#0B4F86`. O componente `app/components/shell/AcentoDoCliente.tsx` aplica o tema.
- O teste `app/lib/__tests__/toque_e_movimento_guard.test.ts` vigia alvo de toque e movimento.

## Comentários antigos no código

Muitos comentários citam `supabase/migrations/`. A pasta não existe mais. As migrations ficam em `db/migrations/`.
