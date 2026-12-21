# Como contribuir

Obrigado pelo interesse. Este documento diz como preparar o ambiente, o que verificar antes de abrir um pull request e as regras que o repositório faz valer.

Para falhas de segurança, **não abra issue pública**: veja [`SECURITY.md`](SECURITY.md). A conduta esperada está em [`CODE_OF_CONDUCT.md`](CODE_OF_CONDUCT.md).

## Antes de começar

- Leia [`docs/desenvolvimento.md`](docs/desenvolvimento.md) (regras de trabalho), [`docs/arquitetura.md`](docs/arquitetura.md) (pastas e isolamento entre clientes) e [`docs/banco.md`](docs/banco.md) (migrations).
- Atualize o seu clone e confira o atraso em relação a `main` antes de começar. Trabalho feito sobre uma base velha vira retrabalho.
- Uma mudança grande de fluxo, de arquitetura ou de usabilidade começa por uma issue ou uma conversa com a mantenedora, antes do código.
- Os comentários do código trazem, em muitos lugares, **códigos históricos de tarefas internas** (por exemplo `T-123`) e referências a documentos que não estão neste repositório. Eles não significam nada para quem chega de fora. Ignore-os. Não os copie para código novo.

## Preparar o ambiente

Você precisa do Node.js da versão de [`.nvmrc`](.nvmrc) (24) e do npm.

```bash
cd app
npm ci
```

Para rodar a suíte de acesso (verificação 4) você também precisa do Docker.

Para ver o aplicativo funcionando, instale a pilha de servidor próprio ([`docs/instalacao.md`](docs/instalacao.md), caminho A). O roteiro de desenvolvimento com `npm run dev` apontado para uma pilha local não está documentado: CONFERIR.

## As quatro verificações

Uma mudança só está pronta quando as quatro passam. O GitHub roda as mesmas em cada pull request, mas rode antes de enviar.

Em `app/`:

```bash
npm run typecheck                # 1. tipos (tsc --noEmit)
npx vitest run --pool=forks      # 2. testes unitários e de paridade
npm run build                    # 3. next build
```

A verificação 4 é a **suíte de acesso entre clientes**, que roda num Postgres com PostGIS e prova o isolamento por RLS (resultado esperado: `Todos os 1083 casos PASSaram.`). Na raiz do repositório, em Linux:

```bash
docker run -d --name estrata_ci_pg -p 127.0.0.1:54399:5432 -e POSTGRES_PASSWORD=testpw postgis/postgis:17-3.5
# espere alguns segundos até o banco aceitar conexões
docker exec estrata_ci_pg psql -U postgres -c "create database estrata_ci"
docker run --rm --network host -v "$PWD":/repo -w /repo postgis/postgis:17-3.5 \
  db/tools/migrate.sh postgresql://postgres:testpw@127.0.0.1:54399/estrata_ci
docker exec -i estrata_ci_pg psql -U postgres -d estrata_ci -v ON_ERROR_STOP=1 -f /dev/stdin < db/tests/rls_isolation_test.sql
docker rm -f estrata_ci_pg     # limpeza
```

Em Windows e macOS (Docker Desktop) os scripts de `app/package.json` fazem o mesmo: `npm run db:local:up`, `npm run db:local:reset`, `npm run db:local:migrate` e `npm run test:rls:local`.

Se você mexeu em `db/tools/migrate.sh`, rode também `db/tests/migrate_registro_test.sh` (instruções no cabeçalho do arquivo). Se mexeu no comando da primeira empresa, rode `db/tests/instalacao_primeira_test.sh` (cabeçalho do arquivo).

Quando a mudança aparece na tela, abra-a no navegador, no celular e no computador, contra um banco de desenvolvimento. Não aponte o ambiente local para um banco de produção. O GitHub também roda o **roteiro automático de tela** (job "Roteiro de tela", Playwright, pasta [`e2e/`](e2e/README.md)); para rodá-lo na sua máquina, siga o `e2e/README.md`.

## Teste primeiro

- **Bug:** escreva o teste que reproduz, veja-o falhar, depois corrija.
- **Funcionalidade:** escreva o teste do comportamento, veja-o falhar, depois implemente.
- **Nunca apague um teste para ficar verde.** Se mudou o comportamento de propósito, adapte o teste e explique o motivo na descrição do pull request.

## Migrations

- A base do banco é `db/migrations/0001_base.sql`. Existem também a `0176_ver_relatorios.sql`, a `0177_projeto_nome_unico.sql`, a `0178_ensaio_ver_relatorios.sql`, a `0179_auditoria_leitura.sql`, a `0180_lote_fp_tabela_propria.sql` a `0181_evento_acesso.sql`, a `0182_ficha_decisao.sql`, a `0183_ficha_exclusao_so_admin.sql`, a `0184_restaurar_versao_localizacao.sql`, a `0185_auditoria_vinculo_com_cliente.sql`, a `0186_evento_acesso_bloqueio_convite.sql`, a `0187_registrar_aplicacao_apontador_fiscal.sql`, a `0188_espera_crescente_login.sql`, a `0189_foto_aplicacao_autor.sql`, a `0190_vinculo_projeto_atomico.sql`, a `0191_administrador_atomico.sql`, a `0192_limpeza_diaria_protecao_acesso.sql`, a `0193_evento_acesso_so_aplicativo.sql` a `0194_ultimo_administrador_ativo.sql`, a `0195_ultimo_administrador_regra_unica.sql` a `0196_bloqueio_exige_motivo.sql`, a `0197_vw_aplicacao_lote.sql`, a `0198_obra_contrato.sql`, a `0199_envio_unico_aplicacao.sql` e a `0200_aplicacao_aberta_de_outro_dia.sql`. A migration nova é a `0212` e segue **sem lacuna**: `0212`, `0213`, `0214`. O `migrate.sh` exige que a primeira depois da base seja a `0176`.
- **Nunca** crie arquivo de `0002` a `0175` (faixa reservada) e **nunca** edite uma migration já aplicada: crie outra.
- Tabela nova de cliente: `tenant_id`, RLS ligada, política de leitura e de escrita e casos novos em `db/tests/rls_isolation_test.sql`, no mesmo pull request.
- Mudou papel ou regra de acesso no SQL? No mesmo PR: a função compartilhada em `app/lib/auth.ts`, a matriz da página `/admin/permissoes` e o teste de acesso.
- Lista de valores que existe também em CHECK ou enum do banco: constante exportada no `status.ts` ou `schema.ts` do assunto e um teste de paridade (modelo: `app/lib/__tests__/status_paridade_sql.test.ts`).
- Passo a passo e a trava do `migrate.sh`: [`docs/banco.md`](docs/banco.md).

## Nada de dado de cliente, de terceiro ou de segredo

- **Não coloque nome, CNPJ, e-mail, endereço de sistema ou documento de cliente real** em código, teste, comentário, exemplo ou documento. Use nomes fictícios: "Concessionária Exemplo", "Concessão Exemplo", `concessionaria-exemplo`, `exemplo.com.br`, rodovias genéricas.
- **Não coloque material de terceiros** (logotipo, fonte, planilha, norma privada) no repositório. Fórmulas e limites citam normas públicas (DNIT, DNER, ABNT, ASTM).
- **Nenhum segredo** em arquivo do repositório: valores só em `.env.local` e `.env` (ignorados pelo git) ou no painel de hospedagem. Os arquivos de exemplo (`app/.env.example`, `deploy/servidor-proprio/.env.exemplo`) listam nomes e valores fictícios.
- O nome do produto em texto vem das constantes de `app/lib/brand.ts`, nunca de um literal em tela, e-mail ou relatório.

## As guardas automáticas

Alguns testes existem só para impedir que certas coisas voltem. Se uma delas falhar, corrija o texto ou o arquivo; **não acrescente exceção** sem conversar antes.

| Teste (`app/lib/__tests__/`) | O que protege |
|---|---|
| `referencias_cliente_ausentes.test.ts` | Nenhum arquivo de texto do repositório identifica um cliente real ou sistema fechado de alguém. Os termos proibidos ficam como resumos (hash), para o teste não publicar o que proíbe. |
| `referencias_terceiros_ausentes.test.ts`, `ativos_terceiros_ausentes.test.ts` | O código não cita planilhas, pastas ou empresas de terceiros, e logotipos e fontes de outra empresa não voltam. |
| `licenca_aberta.test.ts` | `LICENSE` é a Apache-2.0, `NOTICE` e `MARCA.md` existem, cada fonte distribuída leva o texto da OFL. |
| `marca_fabricante.test.ts` | A razão social do titular não aparece dentro de `app/` fora dos textos legais; nome e endosso seguem a regra da marca. |
| `nome_produto_guard.test.ts` | Texto visível não traz o nome anterior do produto; o nome vem de `app/lib/brand.ts`. |
| `documentos_publicos.test.ts` | Os documentos públicos existem, os links e caminhos citados existem, nenhum documento cita arquivo privado, e `docs/configuracao.md` bate com as variáveis que o código lê. |
| `server_actions_guard.test.ts` | Toda Server Action confere a sessão. |
| `foco_visivel_guard.test.ts` | Nenhum controle apaga o anel de foco sem pôr outro. |

## Nomes internos mantidos de propósito

Alguns identificadores técnicos (cookies, chaves de armazenamento do navegador, nome do pacote, do banco, de contêiner, volume e rede, o esquema `supabase_migrations`, arquivos `app/lib/supabase-*`) mantêm um nome anterior do produto. **Não os renomeie.** Trocar um deles desconecta usuários, perde fila offline ou quebra instalações existentes. A lista e o motivo estão em [`docs/desenvolvimento.md`](docs/desenvolvimento.md), seção "Nomes internos".

## Commits e pull requests

- Branch com nome curto do assunto (`feat/<assunto>` ou `fix/<assunto>`).
- Commits pequenos, com mensagem em inglês no imperativo (`fix: reject empty slug`).
- O pull request descreve **o que mudou, por que e como você verificou** (as quatro verificações). Use o modelo que o GitHub oferece.
- Código, commits e pull requests em inglês; telas, mensagens ao usuário, comentários e documentos em português do Brasil.
- Um pull request pequeno e focado é revisado mais rápido do que um grande. Não refatore o que não é do assunto.
- O merge em `main` é feito pela mantenedora, depois da verificação automática verde.

## Licença das contribuições

Ao enviar uma contribuição, você concorda que ela é licenciada sob a mesma licença do projeto, a **Apache-2.0** (entrada igual à saída), e que você tem o direito de enviá-la. Não é preciso assinar nenhum acordo à parte. O texto da licença está em [`LICENSE`](LICENSE); a titular e os créditos de terceiros, em [`NOTICE`](NOTICE); o que a licença não cobre (nome, endosso e logotipo), em [`MARCA.md`](MARCA.md).
