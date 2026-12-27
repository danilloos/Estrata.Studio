# Desenvolvimento

Regras para quem escreve código aqui (pessoa ou agente de IA). Estrutura em `docs/arquitetura.md`; banco em `docs/banco.md`.

## Antes de codar

- Atualize o repositório e confira o atraso em relação a `origin/main` antes de começar.
- Procure o que já existe: formatadores em `app/lib/domain/format.ts`, leitura de formulário em `app/lib/form/`, hooks em `app/lib/hooks/`. Extraia código comum na segunda cópia idêntica, não na quinta parecida.
- Sem abstração com um só uso. Biblioteca nova só se `zod`, `Intl` e `clsx` não resolvem.
- Cada assunto segue a mesma fatia: `actions.ts`, `queries.ts`, `schema.ts`, `status.ts`.
- Decisão de fluxo, arquitetura ou usabilidade que o código não responde: pergunte ao dono antes de decidir.

## Teste primeiro

- Bug: escreva o teste que reproduz, veja falhar, depois corrija.
- Funcionalidade: escreva o teste do comportamento, veja falhar, depois implemente.
- Nunca apague teste existente para ficar verde. Mudou o comportamento de propósito? Adapte o teste e explique o motivo no PR.

## Isolamento entre clientes (RLS)

- Toda tabela de cliente tem `tenant_id` e RLS ligada. A política usa `current_tenant_id()`.
- Mudou papel ou regra de acesso no SQL? No mesmo PR: a função compartilhada em `lib/auth.ts`, a matriz da página `/admin/permissoes` e o caso na suíte `db/tests/rls_isolation_test.sql`.
- Operação privilegiada usa `createAdminClient()` (conexão do dono), só no servidor.

## Erros do banco

Classifique por SQLSTATE com `classificarErroBanco` (`app/lib/db/erro.ts`). O assunto escolhe só a frase para o usuário. Nunca reconheça erro por regex no texto da mensagem.

## Permissões

A decisão "pode administrar", "admin ou gestor" passa por função compartilhada em `app/lib/auth.ts` (`autorizar`, `podeAdministrar`, `resolveUserContext`). Botão e action usam a mesma função. Não compare papel por texto.

## Listas com teste de paridade

Lista de valores (status, classes, papéis) tem uma constante exportada no `status.ts` ou `schema.ts` do assunto dono. Se a lista também existe em CHECK ou enum do banco, escreva um teste de paridade. Modelo: `app/lib/__tests__/status_paridade_sql.test.ts`. O helper `app/lib/__tests__/base_sql.ts` lê o arquivo SQL e extrai listas e corpos de função.

## Como editar

- Português do Brasil em telas, mensagens e comentários. Código, commits e PRs em inglês.
- Mantenha o fim de linha do arquivo.
- Tailwind 4 não tem `tailwind.config.ts`. Cores, tipografia e forma ficam em `@theme` dentro de `app/app/globals.css`.
- Não coloque segredo no repositório. Valores só em `.env.local` (não versionado) e no painel de hospedagem. O `app/.env.example` lista nomes, nunca valores.
- Material de terceiros (logotipo, fonte, planilha, norma privada) não entra no repositório. Fórmulas e limites citam normas públicas (DNIT, DNER, ABNT, ASTM).

## Variáveis da instalação

A configuração da instalação (quem opera os dados, endereço, remetente, monitoramento) vem do ambiente, nunca de literal no código. Nomes (referência completa em `docs/configuracao.md`; exemplos em `app/.env.example`):

- Operador dos dados, lidas só por `app/lib/instalacao/config.ts`: `INSTALACAO_OPERADOR_NOME`, `INSTALACAO_OPERADOR_NOME_CURTO`, `INSTALACAO_OPERADOR_CNPJ`, `INSTALACAO_OPERADOR_CIDADE`, `INSTALACAO_OPERADOR_CONTATO`, `INSTALACAO_SUBOPERADORES`, `INSTALACAO_SUBOPERADORES_POLITICA`, `INSTALACAO_LOCAL_DADOS`, `INSTALACAO_NOTA_TRANSFERENCIA`.
- Endereço e e-mail: `NEXT_PUBLIC_APP_URL` (ARG de build; obrigatória em produção), `EMAIL_REMETENTE` (obrigatória em produção).
- Monitoramento: `MONITORAMENTO_ATIVO` (sinônimo aceito: `RENDER=true`), `NEXT_PUBLIC_SENTRY_DSN`.
- Servidor próprio: `AUTH_BASE_URL`, `DATA_API_URL`, `AUTH_ORIGIN` (sinônimos dos `NEON_*`, lidos só por `app/lib/instalacao/servicos.ts`), `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_SECURE`, `EMAIL_MOTOR`, `MAPA_ESTILO_URL`, `MAPA_ESTILO_HIBRIDO_URL`. O serviço `auth/` tem testes próprios: `cd auth && npm test`.
- Marca: não é variável. Fica em `app/lib/brand.ts` e `app/lib/marca_desenho.ts` (mais `app/public/offline.html` e os ícones).

## Nome do produto e nomes internos

- O nome que o cliente lê é "Stratto.studio", sempre inteiro e só com o primeiro S maiúsculo. Ele vem das constantes de `app/lib/brand.ts` (`NOME_PRODUTO`, `ENDOSSO_FABRICANTE`). Tela, e-mail, PDF e Excel leem dali. Marca e logotipo: `DESIGN.md`.
- O teste `app/lib/__tests__/nome_produto_guard.test.ts` falha se um texto fora de comentário ainda traz o nome anterior, salvo os identificadores internos da lista dele.
- **Nomes internos mantidos de propósito** (trocar um deles desconecta usuários, perde fila offline ou quebra instalações existentes):
  - cookies `pc_session`, `pc_jwt` e `pavicycle_*`; chaves, eventos e bancos de armazenamento do navegador `pavicycle:*`, `pavicycle.*` e `pavicycle-*` (IndexedDB, caches do service worker);
  - nome do pacote npm, do serviço em `render.yaml`, do banco, do bucket, de container, volume e rede do Docker (`pavicycle*`);
  - esquema do registro de migrations `supabase_migrations` e arquivos `app/lib/supabase-*`;
  - componente `RodapePavicycle` e imagem `app/public/brand/pavicycle-studio-lockup.png` (usada no e-mail).
- Os identificadores com `estrata` (cookie, rascunho, banco, contêiner e pacote do aplicativo de campo) e o endereço do repositório também ficam: vêm do nome anterior, Estrata.Studio.

## Verificação antes de entregar

Em `app/`, nesta ordem:

```bash
npm run typecheck                          # sem erro
npx vitest run --pool=forks                # todos os testes passam
npm run build                              # next build compila
npm run db:local:up                        # só na primeira vez: container PostGIS na porta 54329
npm run db:local:reset && npm run db:local:migrate && npm run test:rls:local
```

Os scripts `db:local:*` assumem Docker Desktop (Windows e macOS). Em Linux, os comandos equivalentes estão em `CONTRIBUTING.md`. A suíte de acesso termina com `Todos os 1300 casos PASSaram.` (o número sobe a cada caso novo; `db/tests/README.md` guarda o atual). Se mexeu em `db/tools/migrate.sh`, rode também `db/tests/migrate_registro_test.sh` (`docs/banco.md`).

Quando a mudança aparece na tela, faça também o passe visual no navegador (celular e computador) em um banco de desenvolvimento. Não aponte o ambiente local para o banco de produção.

## Espelho de imagens da verificação

O Docker Hub limita downloads feitos pelas máquinas do GitHub e já derrubou a verificação. Por isso o GitHub guarda uma cópia pública das imagens em `ghcr.io/<dono>/estrata-espelho/<nome>:<versão>`.

- A lista das imagens fica em `.github/imagens-espelho.txt`. Uma imagem por linha, com versão.
- A verificação baixa pelo script `.github/scripts/imagem-espelho.sh`: primeiro o espelho, depois o Docker Hub. Nunca faz login.
- Para renovar, abra Actions, escolha "Espelhar imagens" e clique em "Run workflow". O fluxo também roda sozinho no dia 1 de cada mês.
- Trocou a versão de uma imagem no compose? Troque a mesma linha na lista e rode o fluxo. `db/tests/imagem_espelho_test.sh` reprova se a lista e o compose divergem.
- `node:24-alpine` não tem versão fixa: o espelho guarda a imagem do dia da última cópia.

## Largura no celular

Nenhuma tela pode ser mais larga que a janela (rolagem horizontal da página). Tabela ou grade larga rola dentro do próprio quadro, que não passa da janela. Não use `overflow-x: hidden` na página para esconder o problema.

`app/scripts/medir-largura-celular.mjs` mede isso em um app no ar: abre as telas que já estouraram (e, com `ROTAS_JSON`, as rotas estáticas do inventário de telas), compara `scrollWidth` com `clientWidth` em 390 e 360 px e lista os elementos que passam da janela. Sai com código 1 se alguma tela passar da largura ou redirecionar. Somente leitura. Roda dentro do contêiner do Playwright (`mcr.microsoft.com/playwright:v1.61.1-jammy`, `--network host`), com `npm i playwright@1.61.1` em `/tmp`; copie o script para `/tmp` e rode `node`. Variáveis (cabeçalho do script): `BASE`, `TELAS_EMAIL`, `SENHA_ARQUIVO`, `TELAS_OBRA`, `LARGURAS`, `SAIDA` (PNGs de página inteira), `SO` (regex da rota), `ROTAS_JSON`, `JSON_SAIDA`. O job de atualização das telas deve rodá-lo e tratar código 1 como defeito.

Causas comuns: filho de `flex` sem `min-w-0` (campo ao lado de botão), `select` sem `max-w-full`, texto `whitespace-nowrap` em fila, tabela sem quadro com `overflow-x-auto`, `grid` sem `grid-cols-1` na base, grupo com `flex-shrink-0`.

## Fluxo de entrega

1. Branch `feat/<assunto>` ou `fix/<assunto>`.
2. Commits pequenos, mensagem em inglês.
3. PR com a descrição do que mudou e de como foi verificado (o modelo do GitHub traz a lista).
4. O merge em `main` é feito pela mantenedora, depois da verificação automática verde.

O GitHub roda as verificações em cada PR (`.github/workflows/verificacao.yml`): tipos, testes, build, suíte de acesso, testes do login, auditoria de dependências e o roteiro automático de tela (`e2e/`, ainda não obrigatório). Rode-as antes de enviar. Passo a passo para contribuir: `CONTRIBUTING.md`.
