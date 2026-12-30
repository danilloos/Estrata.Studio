# Instruções para assistentes de IA e para quem chega agora

Este repositório é o PaviTrack.Studio (nome sempre inteiro; endosso "PaviTrack.Studio by vdc.studio"), plataforma de engenharia rodoviária de um só código-base, em código aberto (Apache-2.0). Leia [`CONTRIBUTING.md`](CONTRIBUTING.md) e [`docs/desenvolvimento.md`](docs/desenvolvimento.md) antes de editar. São a fonte das regras de código, teste e verificação.

## Onde está cada coisa

- Aplicativo em `app/` (Next.js 16, React 19, TypeScript 7, Tailwind 4). Login do servidor próprio em `auth/`. Banco em `db/` (Postgres, RLS por cliente). Pilha de servidor próprio em `deploy/servidor-proprio/`. O mapa completo está no [`README.md`](README.md).
- Estrutura e regra de módulos: [`docs/arquitetura.md`](docs/arquitetura.md). Banco e migrations: [`docs/banco.md`](docs/banco.md). Decisões vigentes: [`docs/decisoes.md`](docs/decisoes.md). Visual e marca: [`DESIGN.md`](DESIGN.md).
- Instalar, configurar, atualizar e fazer backup: [`docs/instalacao.md`](docs/instalacao.md), [`docs/configuracao.md`](docs/configuracao.md), [`docs/atualizacao.md`](docs/atualizacao.md), [`docs/backup.md`](docs/backup.md).
- Nome do produto em texto: constantes de `app/lib/brand.ts` (`NOME_PRODUTO`, `ENDOSSO_FABRICANTE`). Nunca escreva o nome como literal em tela, e-mail ou relatório.
- Os comentários do código trazem códigos históricos de tarefas internas (como `T-123`) e referências a documentos que não estão aqui. Não significam nada para quem chega de fora: ignore-os e não os copie.

## Regras

- Teste primeiro: bug vira teste que falha, depois correção. Não apague teste para ficar verde.
- Toda tabela de cliente tem `tenant_id` e RLS. Mudou acesso? Atualize `app/lib/auth.ts`, a matriz de `/admin/permissoes` e a suíte `db/tests/rls_isolation_test.sql` no mesmo PR.
- Existem `0001` (base) e as seguintes a partir de `0176`, sem lacuna. A migration nova leva o número seguinte ao da última em `db/migrations/`. Nunca crie arquivo de `0002` a `0175` nem edite migration já aplicada ([`docs/banco.md`](docs/banco.md)).
- Erro do banco: `classificarErroBanco` (por SQLSTATE), nunca regex no texto.
- Permissão: função compartilhada de `app/lib/auth.ts`, nunca comparação de papel por texto.
- Lista de valores que existe também no banco: constante exportada + teste de paridade.
- Nomes internos mantêm o nome anterior de propósito (cookies, chaves de armazenamento do navegador, nome do pacote, do serviço, do banco, de contêiner, volume e rede, esquema `supabase_migrations`, arquivos `supabase-*`). Não renomeie. A lista está em [`docs/desenvolvimento.md`](docs/desenvolvimento.md), seção "Nomes internos".
- Banco descartável de teste sobe com `docker run --rm` ou é removido com `docker rm -fv`. Sem o `-v`, cada contêiner deixa um volume anônimo de ~400 MB em `/var/lib/docker`.
- Nunca leia nem grave `.env*` (exceto os modelos `app/.env.example` e `deploy/servidor-proprio/.env.exemplo`). Segredo não entra em arquivo do repositório. Nunca aponte o ambiente local para um banco de produção.
- Não coloque dado de cliente real (nome, CNPJ, e-mail, documento) nem material de terceiros (logotipo, fonte, planilha, norma privada) no repositório. Use nomes fictícios: "Concessionária Exemplo", `exemplo.com.br`.
- Documento descreve o que existe, sem narrar histórico, sem código de tarefa interna e sem citar arquivo privado.
- Em dúvida sobre fluxo, arquitetura ou usabilidade, pergunte à mantenedora antes de decidir.

## Verificação antes de entregar

Em `app/` (detalhe, inclusive a suíte de acesso em Linux, em [`CONTRIBUTING.md`](CONTRIBUTING.md)):

```bash
npm run typecheck
npx vitest run --pool=forks
npm run build
npm run db:local:up              # só na primeira vez (Windows e macOS)
npm run db:local:reset && npm run db:local:migrate && npm run test:rls:local
```

O GitHub roda as mesmas verificações em cada pull request.
