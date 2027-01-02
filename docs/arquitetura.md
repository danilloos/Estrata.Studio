# Arquitetura

## Visão geral

Um aplicativo Next.js, um banco Postgres. O navegador fala com o servidor Next.js. O servidor fala com a API de dados (compatível com PostgREST) e o login (Better Auth) sobre o banco, com um armazenamento compatível com S3 (arquivos) e com um provedor de e-mail (Resend ou SMTP).

Com serviços gerenciados (`docs/instalacao.md`, caminho B):

```
navegador (PWA) --> Next.js --> API de dados (compatível com PostgREST) --> Postgres (RLS)
                            --> login (Better Auth gerenciado)
                            --> armazenamento S3 (fotos e anexos) e e-mail (Resend ou SMTP)
```

Servidor próprio (`deploy/servidor-proprio/`, `docs/instalacao.md`, caminho A), mesmo aplicativo, outros serviços por baixo:

```
navegador --> proxy (Caddy, TLS) --> Next.js --> PostgREST (RLS) --> Postgres + PostGIS
                                              --> login (auth/, Better Auth) --> Postgres, esquema neon_auth
                              --> arquivos (SeaweedFS, S3) <-- links assinados      SMTP (e-mail)
```

O login grava o JWKS num arquivo e avisa o PostgREST por `NOTIFY pgrst`. O aplicativo escolhe os endereços por variável (`AUTH_BASE_URL`/`NEON_AUTH_BASE_URL`, `DATA_API_URL`/`NEON_DATA_API_URL`) e o e-mail por `RESEND_API_KEY` ou `SMTP_HOST`.

- Onde os dados ficam em repouso é escolha de quem opera a instalação; os Termos citam o local pela variável `INSTALACAO_LOCAL_DADOS` (`docs/configuracao.md`).
- Sem Realtime e sem funções de borda ou funções do provedor.
- Operação privilegiada usa conexão direta do dono do banco (`createAdminClient()`), nunca um papel de serviço por HTTP.

## Pastas de `app/`

| Pasta | Conteúdo | Pode importar de |
|---|---|---|
| `app/` | Rotas, layouts, route handlers | `components/`, `lib/` |
| `components/` | `ui/` (peças sem regra de negócio) e uma pasta por assunto | `lib/` |
| `lib/domain/` | Cálculo puro: normas, fórmulas, catálogos | só `lib/domain/` e bibliotecas |
| `lib/<assunto>/` | `actions.ts`, `queries.ts`, `schema.ts`, `status.ts` | `lib/domain/`, plataforma |
| `lib/auth.ts`, `lib/db/`, `lib/neon/` | Plataforma: sessão, permissões, erros do banco, arquivos | bibliotecas |

Regras (ainda sem teste automático de imports; a revisão de código as vigia):

1. As setas só descem: `app/` → `components/` → `lib/`. `lib/` nunca importa `app/` nem `components/`.
2. `lib/domain/` não importa `queries`, `actions`, `components/` nem `lib/hooks/`. Se precisa de dado do banco, recebe por parâmetro.
3. `components/ui/` não conhece assunto de negócio. Peça que importa `lib/<assunto>` fica em `components/<assunto>/`.
4. Arquivo com prefixo `_` é interno do assunto.
5. Uma lista de valores (status, classes, papéis) tem uma constante exportada no `status.ts` ou `schema.ts` do assunto dono. Se a lista existe também no banco, há teste de paridade (veja `docs/desenvolvimento.md`).

## Clientes e isolamento (RLS)

Hierarquia: **cliente (`tenant`) → concessão (`projeto`) → obra**. Cada usuário (`app_user`) pertence a **um** cliente.

- O JWT do usuário chega ao banco pela Data API. As funções `current_tenant_id()`, `user_has_obra()`, `user_obra_ids()` e `is_tenant_admin()` leem esse JWT.
- Toda tabela de negócio tem `tenant_id` e política RLS que compara com `current_tenant_id()`.
- Papel por concessão (`projeto_membership`): `admin`, `gestor`, `operador`, `leitor`, `fiscal_usina`, `apontador`, `laboratorio`. Papel de plataforma: `platform_admin`, que assume um cliente com motivo registrado.
- Decisão de permissão passa por função compartilhada em `lib/auth.ts` (`autorizar`, `podeAdministrar`). Botão e action usam a mesma função. Nunca compare papel por texto na tela.
- A suíte `db/tests/rls_isolation_test.sql` prova o isolamento (veja `docs/banco.md`).

## Regra de módulos (norma para código novo)

O produto tem três camadas. Esta é a regra para todo código novo.

| Camada | O que contém | Estado |
|---|---|---|
| Plataforma | Login, sessão, banco, arquivos, formatação, formulários | existe |
| Núcleo | Cliente, usuário, permissão, concessão, malha por km, cadastro rodoviário (`docs/cadastro-rodoviario.md`), fontes de material, materiais | existe, misturado com Execução; a separar; cadastro rodoviário a implementar |
| Módulos de produto | Execução; Planejamento | Execução existe; Planejamento a implementar |

A monitoração do pavimento (campanhas, cargas de leitura, limites e referência de km; `docs/banco.md`) segue a regra: código em `app/lib/pavimento/monitoracao/` e telas em `app/app/(concessao)/pavimento/`; liga-se ao resto por id no banco (concessão, cliente) e pela função `pavimento_converter`, sem importar outro módulo de produto. A leitura da planilha (conferência do arquivo, SheetJS e leitura das linhas) roda num worker (`worker_threads`, `leitura.worker.ts`), para o laço de eventos do servidor continuar respondendo ao `/api/health` em instância de 0,15 CPU.

Contratos (contrato, serviços, histórico de preço por data-base e vínculo pessoa-empresa; `docs/banco.md`): código em `app/lib/contratos/` (`actions.ts`, `queries.ts`, `schema.ts` e `planilha.ts`, a leitura da planilha `.xlsx` de serviços e preços), cálculo puro em `app/lib/domain/contrato.ts`, componentes em `app/components/contratos/` e telas em `app/app/(concessao)/contratos/`. O bloco "Empresa da pessoa" fica na ficha do usuário (`app/app/(admin)/admin/usuarios/[id]/`). Liga-se ao resto por id no banco: concessão, empreiteira ou usina e pessoa. A permissão passa por `podeVerPreco`, `temEmpresa` e `podeVerContratos` em `app/lib/auth.ts`, e o valor em reais da produção e da medição passa por `podeVerValor`. A regra de quem lê e grava mora no banco (`projetos_ve_preco`, `contratos_da_empresa`, `pode_ver_valor_obra`); a tela só escolhe o que mostrar.

Contrato:

1. Um módulo de produto importa da plataforma e do núcleo. Nunca importa de outro módulo de produto.
2. Módulos se ligam por id no banco e por função do núcleo, nunca por import.
3. `lib/domain/` continua sendo cálculo puro.
4. Cada tabela pertence a um módulo. Um teste lê a migration e falha se existir tabela sem dono. **A implementar.**
5. Um teste de arquitetura falha se `lib/plan` importar `lib/exec` ou o inverso. **A implementar.**

Estrutura alvo (**a implementar**; hoje as pastas de Execução ficam direto em `lib/<assunto>/`):

```
app/app/(nucleo)/  (execucao)/  (planejamento)/     rotas por módulo
lib/nucleo/   lib/exec/<assunto>/   lib/plan/<assunto>/
components/{ui,nucleo,exec,plan}/
modulos.ts            manifesto: id, rótulo, itens de menu, tabelas, papéis
```

Banco alvo (**a implementar**): esquema `public` para núcleo e Execução; esquema `plan` para Planejamento (resolve colisão de nomes como `projeto` e `trecho`); catálogo de plataforma como linhas com `tenant_id` nulo (leitura por todos, escrita só do `platform_admin`).

## Como um módulo será ligado por cliente (a implementar)

Tabela `tenant_modulo(tenant_id, modulo, ativo)`. Vale em três pontos:

1. Menu (`menuDoPapel` em `app/lib/nav.ts`) esconde itens de módulo desligado.
2. O layout do grupo de rotas do módulo recusa o acesso.
3. A função SQL `modulo_ativo('<módulo>')` entra nas políticas RLS das tabelas do módulo.

Esconder item de menu não é controle de acesso: a RLS e as checagens de cada tela continuam valendo.

## Hospedagem

Um serviço web (`app/Dockerfile.prod`), com `/api/health` como verificação de saúde; `render.yaml` é um exemplo de descrição para a hospedagem Render. Segredos só no ambiente de quem hospeda, nunca no repositório. Instalação: `docs/instalacao.md`. Variáveis: `docs/configuracao.md`. Atualização e backup: `docs/atualizacao.md` e `docs/backup.md`.
