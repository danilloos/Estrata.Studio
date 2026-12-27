# Stratto.studio

Plataforma de engenharia rodoviária em código aberto (Apache-2.0). Controle tecnológico e rastreabilidade dos materiais de obras rodoviárias, num só código-base, com módulos que cada cliente liga ou desliga. Desenvolvida pela VDC Engenharia e Planejamento Ltda, com o crédito "Stratto.studio by vdc.studio".

## Para quem é

Para quem constrói, fiscaliza e opera rodovias e precisa provar a qualidade do que foi aplicado: concessionárias, empreiteiras, laboratórios e equipes de fiscalização. Uma instalação serve uma empresa ou várias. Cada empresa só enxerga os próprios dados: o isolamento é feito pelo banco (RLS), não por filtros escritos em cada tela.

## O que existe e o que ainda não existe

| Módulo | Estado | O que faz |
|---|---|---|
| Execução | **Existe** | Usina, pista, laboratório, fichas de ensaio, não conformidades, jazidas, sondagens, malha por quilômetro, aplicação e medição, com rastreabilidade dos materiais. |
| Planejamento | **A implementar** | Estudos de pavimento, cenários, custos e logística. Só especificado. |
| Cadastro rodoviário | **Especificado, não construído** | Descrição da rodovia em células de 20 m, com a estrutura do pavimento e a história dos serviços. A especificação está em [`docs/cadastro-rodoviario.md`](docs/cadastro-rodoviario.md). |
| Ligar e desligar módulos por cliente | **A implementar** | Hoje todos os módulos existentes ficam ligados. O desenho está em [`docs/arquitetura.md`](docs/arquitetura.md). |

Telas de exemplo não estão no repositório.

## Início rápido

Para instalar do zero e chegar ao primeiro login, siga [`docs/instalacao.md`](docs/instalacao.md). Há dois caminhos:

- **Servidor próprio**: uma pilha de contêineres (banco, login, API de dados, arquivos, aplicativo e proxy com HTTPS), sem conta em fornecedor. Resumo em [`deploy/servidor-proprio/README.md`](deploy/servidor-proprio/README.md).
- **Serviços gerenciados**: banco, login, API de dados, bucket de arquivos e e-mail contratados, e o aplicativo num contêiner.

Todas as variáveis de ambiente estão em [`docs/configuracao.md`](docs/configuracao.md).

## Tecnologia

| Camada | Tecnologia |
|---|---|
| Aplicativo | Next.js 16 (App Router), React 19, TypeScript 7, Tailwind 4 (tokens visuais em `app/app/globals.css`) |
| Validação e formulários | zod 4, react-hook-form |
| Gráficos | recharts 3 |
| Planilhas | SheetJS 0.20.3, empacotado em `app/vendor/` (o pacote do npm parou na 0.18.5) e exceljs |
| Navegadores | Chrome ou Edge 111, Safari 16.4, Firefox 128 ou mais novos (exigência do Tailwind 4); em navegador mais antigo o sistema mostra um aviso na tela |
| Banco | Postgres 17 com PostGIS; isolamento entre clientes por RLS |
| Acesso a dados | API compatível com PostgREST, com o token do usuário |
| Login | Better Auth (cookie httpOnly, token verificado com `jose`) |
| Arquivos | Armazenamento compatível com S3 |
| E-mail | SMTP ou Resend |
| Erros e logs | `pino`; Sentry 11 opcional |
| Testes | Vitest 5 e a suíte SQL de acesso (`db/tests/`) |

## Como verificar uma mudança

Uma mudança só está pronta quando as quatro verificações passam. Os comandos exatos e o que cada uma protege estão em [`CONTRIBUTING.md`](CONTRIBUTING.md).

```bash
cd app
npm ci
npm run typecheck              # 1. tipos
npx vitest run --pool=forks    # 2. testes
npm run build                  # 3. build
# 4. suíte de acesso entre clientes (Postgres com PostGIS): veja CONTRIBUTING.md
```

O GitHub roda essas verificações em cada pull request (`.github/workflows/verificacao.yml`).

## Mapa do repositório

| Pasta ou arquivo | Conteúdo |
|---|---|
| `app/` | Aplicativo Next.js: `app/` (rotas), `components/`, `lib/` (domínio, auth, banco, arquivos), `scripts/` |
| `auth/` | Serviço de login do servidor próprio (Better Auth) |
| `db/migrations/` | Migrations SQL; hoje `0001_base.sql`, `0176_ver_relatorios.sql`, `0177_projeto_nome_unico.sql`, `0178_ensaio_ver_relatorios.sql`, `0179_auditoria_leitura.sql`, `0180_lote_fp_tabela_propria.sql`, `0181_evento_acesso.sql`, `0182_ficha_decisao.sql`, `0183_ficha_exclusao_so_admin.sql`, `0184_restaurar_versao_localizacao.sql`, `0185_auditoria_vinculo_com_cliente.sql`, `0186_evento_acesso_bloqueio_convite.sql`, `0187_registrar_aplicacao_apontador_fiscal.sql`, `0188_espera_crescente_login.sql`, `0189_foto_aplicacao_autor.sql`, `0190_vinculo_projeto_atomico.sql`, `0191_administrador_atomico.sql`, `0192_limpeza_diaria_protecao_acesso.sql`, `0193_evento_acesso_so_aplicativo.sql`, `0194_ultimo_administrador_ativo.sql`, `0195_ultimo_administrador_regra_unica.sql`, `0196_bloqueio_exige_motivo.sql`, `0197_vw_aplicacao_lote.sql`, `0198_obra_contrato.sql`, `0199_envio_unico_aplicacao.sql` e `0200_aplicacao_aberta_de_outro_dia.sql`; a próxima é `0201` |
| `db/bootstrap/` | Chão de plataforma: papéis, esquemas `auth` e `storage`, extensões |
| `db/tools/` | `migrate.sh`, que aplica o chão e as migrations pendentes |
| `db/tests/` | Suíte SQL de acesso entre clientes e teste do `migrate.sh` |
| `db/integracao/` | Scripts SQL fora das migrations |
| `deploy/servidor-proprio/` | Pilha de contêineres do servidor próprio |
| `docs/` | Documentação (lista abaixo) |
| `.github/` | Verificação automática, modelos de problema e de pull request |
| `DESIGN.md` | Guia visual das telas |
| `AGENTS.md` | Orientação para assistentes de IA e para quem chega agora |
| `render.yaml` | Exemplo de descrição para a hospedagem Render |

## Documentação

- [`docs/instalacao.md`](docs/instalacao.md): instalar do zero até o primeiro login
- [`docs/configuracao.md`](docs/configuracao.md): todas as variáveis de ambiente
- [`docs/atualizacao.md`](docs/atualizacao.md): atualizar, aplicar migrations, rotacionar segredos
- [`docs/backup.md`](docs/backup.md): o que guardar, como restaurar e como testar
- [`docs/publicacao.md`](docs/publicacao.md): índice, notas de hospedagem, ensaio local e primeira empresa
- [`docs/arquitetura.md`](docs/arquitetura.md): pastas, isolamento por cliente e regra de módulos
- [`docs/banco.md`](docs/banco.md): chão de plataforma, migration base, numeração, suíte de acesso
- [`docs/desenvolvimento.md`](docs/desenvolvimento.md): regras de trabalho e nomes internos
- [`docs/decisoes.md`](docs/decisoes.md): decisões vigentes que o código segue
- [`docs/cadastro-rodoviario.md`](docs/cadastro-rodoviario.md): especificação do cadastro da rodovia (a implementar)
- [`docs/origem.md`](docs/origem.md): de onde vem a primeira árvore deste repositório
- [`CONTRIBUTING.md`](CONTRIBUTING.md), [`SECURITY.md`](SECURITY.md), [`CODE_OF_CONDUCT.md`](CODE_OF_CONDUCT.md), [`CHANGELOG.md`](CHANGELOG.md)

## Licença, crédito e marca

O código é livre sob a Apache-2.0 ([`LICENSE`](LICENSE)), com a VDC Engenharia e Planejamento Ltda como titular. Uso comercial e adaptação são permitidos, mantido o crédito de autoria ([`NOTICE`](NOTICE), que também lista o material de terceiros: ícones, fontes e dados públicos). O nome "Stratto.studio", o endosso "vdc.studio" e a logomarca de letras próprias, com o S em três camadas são marca da titular e ficam fora da licença do código: veja [`MARCA.md`](MARCA.md).

## Apoio

O repositório não dá garantia. Consultoria de implantação pode ser contratada com a mantenedora (contato: contato@vdcstudio.eng.br).

## Segurança

Encontrou uma falha de segurança? **Não abra uma issue pública.** Siga [`SECURITY.md`](SECURITY.md).
