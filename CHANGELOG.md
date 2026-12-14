# Registro de mudanças

Todas as mudanças relevantes deste projeto ficam neste arquivo. O formato segue o [Keep a Changelog](https://keepachangelog.com/pt-BR/1.1.0/). Ainda não há versões numeradas: tudo está em "Não lançado" e a versão suportada é o ramo `main`.

Quem atualiza uma instalação deve ler esta página antes ([`docs/atualizacao.md`](docs/atualizacao.md)): ela lista variáveis novas, migrations novas e mudanças que exigem ação.

## [Não lançado]

### Adicionado

- Módulo **Execução**: controle tecnológico e rastreabilidade dos materiais de obras rodoviárias (usina, pista, laboratório, fichas de ensaio, não conformidades, jazidas, sondagens, malha por quilômetro, aplicação e medição).
- Isolamento entre clientes por RLS no banco, com suíte SQL de acesso de 680 casos (`db/tests/rls_isolation_test.sql`).
- Banco: migration base `db/migrations/0001_base.sql`, chão de plataforma `db/bootstrap/00_plataforma_shim.sql` e `db/tools/migrate.sh`, que confere a numeração e o registro (a primeira depois da base é a `0176`; a próxima nova é a `0177`) e aceita `--dry-run`.
- **Aviso de navegador antigo** (`app/components/ui/AvisoNavegador.tsx`): em navegador abaixo de Chrome ou Edge 111, Safari 16.4 ou Firefox 128 (mínimo do Tailwind 4), o sistema mostra, em toda página, o pedido para atualizar o navegador. Os mínimos estão em [`docs/instalacao.md`](docs/instalacao.md).
- **E-mails do sistema com a marca**: todos os e-mails usam uma moldura HTML única (`app/lib/notifications/email-shell.ts`), com o logotipo e as cores do guia visual, e saem também em texto puro.
- **Leitor de planilhas** com SheetJS 0.20.3, empacotado em `app/vendor/` (o pacote do npm parou na 0.18.5, com falhas de segurança conhecidas). O leitor recusa faixas grandes demais antes de abrir o arquivo enviado. Mensagens dos importadores corrigidas.
- **Instalação em servidor próprio** (`deploy/servidor-proprio/`): banco Postgres com PostGIS, serviço de login (`auth/`, Better Auth), API de dados (PostgREST), armazenamento de arquivos com porta S3 (SeaweedFS), aplicativo e proxy com HTTPS (Caddy). Gerador de segredos, servidor de e-mail de teste opcional.
- Comando `npm run instalacao:criar` para criar a primeira empresa e o primeiro administrador, sem enviar e-mail (imprime um link de uso único).
- E-mail por SMTP, além do Resend (`SMTP_HOST`, `EMAIL_MOTOR`).
- Estilo de mapa configurável por `MAPA_ESTILO_URL`, sem chave de terceiro.
- Identidade do operador dos dados nos Termos e na política de privacidade, por variáveis `INSTALACAO_*`. Sem elas o aceite dos Termos é recusado.
- Endereços de login, API de dados e origem com nomes neutros (`AUTH_BASE_URL`, `DATA_API_URL`, `AUTH_ORIGIN`), sinônimos dos `NEON_*`.
- Documentação pública: instalação, configuração, atualização, backup e restauração, contribuição, segurança e código de conduta.
- Verificação automática no GitHub (tipos, testes, build, suíte de acesso, login e auditoria de dependências).
- Licença Apache-2.0, `NOTICE` com a titular e os créditos de terceiros, `MARCA.md` sobre o que a licença não cobre.

### Alterado

- O endereço público (`NEXT_PUBLIC_APP_URL`) e o remetente de e-mail (`EMAIL_REMETENTE`) passaram a ser obrigatórios em produção, sem valor padrão no código. Sem o endereço, `/api/health` responde 503.
- Nome do produto e marca concentrados em `app/lib/brand.ts`.
- **Migration `0176_ver_relatorios`** (exige aplicar no banco): "Ver relatórios" da matriz de permissões passa a valer nas telas, na exportação e no banco. Fichas de ensaio (lista, detalhe e exportação PDF/Excel), indicadores (`/qualidade`) e o quadro de não conformidades (`/nc`) ficam só para proprietário, administrador, gestor, operador e visualizador. Fiscal da usina e apontador voltam para a visão geral; a exportação responde 403. Eles continuam vendo a NC que a própria saída ou descarga abriu e a NC de que são responsáveis. O aplicativo novo funciona antes da migration (aplica a mesma regra pelo papel); a migration pode ir antes do aplicativo.

- **Atualização de bibliotecas**, uma versão maior por pull request: Next.js 15 para 16, React 18 para 19 (com `@react-pdf/renderer` 4.9), TypeScript 5 para 7, Tailwind 3 para 4 (sem `tailwind.config.ts`; os tokens visuais ficam em `@theme` dentro de `app/app/globals.css`; a aparência foi mantida), recharts 2 para 3, zod 3 para 4, `@sentry/nextjs` 10 para 11 (coleta de dados desligada de forma explícita), pino 9 para 10, framer-motion 14 para 15, e as ferramentas de teste (vitest 5, vite 8, jsdom 31). Mais doze atualizações menores e a troca de dependências com alerta de segurança (`unzipper` fixado em 0.12.4 ou mais novo). Quem usa o repositório precisa do Node 24 (`.nvmrc`).
- **Navegadores mínimos**: Chrome ou Edge 111, Safari 16.4 e Firefox 128 (exigência do Tailwind 4). Navegador mais antigo vê o aviso de atualização.
- **Correções vindas do teste com personas** (percurso de cada papel no navegador): quatro defeitos na tela da ficha de ensaio, oito em formulários e importadores, três do ensaio com React 19, e as caixas de aceite dos Termos na página de nova senha, que agora aparecem quando o servidor as exige. Os botões de exportação da ficha passaram a ser links comuns, não links do framework.
- **Comando da primeira empresa**: `npm run instalacao:criar` voltou a rodar (`vite-node` declarado como dependência de desenvolvimento).

### Especificado, ainda não construído

- Módulo **Planejamento**.
- **Cadastro rodoviário** em células de 20 m ([`docs/cadastro-rodoviario.md`](docs/cadastro-rodoviario.md)).
- Ligar e desligar módulos por cliente ([`docs/arquitetura.md`](docs/arquitetura.md)).
