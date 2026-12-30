# Limites e dívida técnica

Este documento lista o que o PaviTrack.Studio ainda não faz e a dívida técnica medida no código. Cada número vem de uma contagem feita sobre os arquivos versionados.

Prioridade P1 significa tratar antes da próxima entrega grande. Prioridade P2 significa tratar quando o arquivo for tocado.

## O que está marcado "a implementar"

| Item | Onde está escrito | Prioridade |
|---|---|---|
| Módulo Planejamento | `README.md` (linhas 14 e 16) | P2 |
| Ligar e desligar módulos por cliente | `README.md`, `docs/arquitetura.md` | P2 |
| Tabela `tenant_modulo` com `modulo_ativo()` | `docs/arquitetura.md` | P2 |
| Esquema `plan` e estrutura de pastas alvo | `docs/arquitetura.md` | P2 |
| Teste de que toda tabela tem módulo dono | `docs/arquitetura.md` | P2 |
| Teste de que `lib/plan` não importa `lib/exec` | `docs/arquitetura.md` | P2 |
| Cadastro rodoviário em células de 20 m | `README.md`, `docs/cadastro-rodoviario.md` | P2 |
| Renumerar os códigos das fichas (FE) | `docs/decisoes.md` (linha 25) | P2 |
| Conferir fórmulas deduzidas com o responsável técnico | `docs/decisoes.md` (linha 26) | P1 |

Recomendação para o último item: as fórmulas deduzidas afetam laudos. Peça a conferência ao responsável técnico antes de usar em obra nova.

Pontos de conferência que os documentos deixam abertos: `CONTRIBUTING.md` (linha 25), `SECURITY.md` (linha 24), `docs/cadastro-rodoviario.md` (linhas 5, 394 e 504), `docs/instalacao.md` (linhas 239 e 249) e `docs/mudanca-banco-producao.md` (linha 60). A volta atrás só de código não foi exercitada (`docs/atualizacao.md`, linha 147).

## Dívida técnica medida

### Arquivos grandes

Foram medidos 1462 arquivos de código versionados (`.ts`, `.tsx`, `.mjs`, `.js`, `.sh`), sem testes e sem a pasta `e2e/`. Sendo: 1418 em `app/`, 9 em `auth/`, 24 em `db/`, 4 em `deploy/`, 1 em `.github/` e 6 em `movel/`.

| Faixa | Arquivos |
|---|---|
| Mais de 400 linhas | 102 |
| Mais de 800 linhas | 15 |
| Mais de 1000 linhas | 8 |

Os 15 maiores:

| Linhas | Arquivo |
|---|---|
| 2744 | `app/lib/domain/ficha_catalogo/FE02_compactacao_isc_cbr.ts` |
| 2425 | `app/lib/domain/ficha_catalogo/FE20_teor_granul_marshall.ts` |
| 1593 | `app/lib/domain/ficha_catalogo/FE19_dui.ts` |
| 1339 | `app/lib/tarefa/nc/queries.ts` |
| 1221 | `app/lib/limite_aceite/schema.ts` |
| 1099 | `app/lib/sondagem/queries.ts` |
| 1095 | `app/lib/auth.ts` |
| 1094 | `app/lib/ficha/queries.ts` |
| 935 | `app/lib/domain/sondagem/planilha.ts` |
| 909 | `app/lib/admin/schema.ts` |
| 888 | `app/lib/domain/ficha_catalogo/FE17_cap_50_70.ts` |
| 873 | `app/scripts/topografia-comando.ts` |
| 855 | `app/lib/domain/ficha_catalogo/FE15_cap_polimero_6085.ts` |
| 850 | `app/lib/domain/ficha_catalogo/_helpers.ts` |
| 816 | `app/lib/domain/ficha_catalogo/FE14_asfalto_borracha.ts` |

As migrações em `db/migrations/` somam 78 arquivos. Quinze deles passam de 400 linhas, mas não entram como dívida, porque uma migração aplicada não muda.

| Item | Prioridade | Recomendação |
|---|---|---|
| Fichas `FE02`, `FE20`, `FE19` | P2 | Dividir por aba só quando alguém alterar a ficha. Cada uma é dados e fórmulas. |
| `app/lib/auth.ts` | P1 | Separar as funções `pode*` por módulo. O arquivo é a barreira de acesso e cresce a cada papel novo. |
| `queries.ts` de NC, sondagem e ficha | P2 | Quebrar por caso de uso ao tocar. |
| `app/lib/limite_aceite/schema.ts`, `app/lib/admin/schema.ts` | P2 | Separar constantes de esquemas de validação. |

### Marcadores TODO e FIXME

A busca não achou marcador real de `TODO` ou `FIXME` no código. Os resultados eram a palavra "TODO" em português, exemplos de formato com "XXX" e a palavra `HACK` como dado de teste na suíte RLS.

### Verificador de estilo

O arquivo `app/package.json` não tem script `lint`. Não há arquivo de configuração de ESLint nem de Prettier. O estilo depende da revisão e dos testes-guarda.

| Item | Prioridade | Recomendação |
|---|---|---|
| Sem linter nem formatador | P2 | Adicionar ESLint e Prettier com regra mínima e rodar na `verificacao.yml`. |

### Auditoria de dependências

O arquivo `app/audit-excecoes.json` existe e contém uma lista vazia (`[]`). Não há exceção ativa. A regra está em `app/scripts/audit-gate.ts`. O gate bloqueia vulnerabilidade alta ou crítica sem exceção com `pacote`, `ghsa`, `ate` e `motivo`. Uma exceção vencida bloqueia de novo.

### Arestas de import contra a arquitetura

O documento `docs/arquitetura.md` define que as dependências só descem: `app/` para `components/` para `lib/`. Ele afirma que não há teste automático de import. A contagem abaixo vem de um script que leu os 1412 arquivos `.ts` e `.tsx` de `app/`, sem testes.

| Aresta que contraria a regra | Imports | Arquivos |
|---|---|---|
| `lib/` importa de `app/` ou de `components/` | 5 | 3 |
| `components/` importa de `app/` | 2 | 2 |
| `lib/domain/` importa de `lib/hooks/` (só tipo) | 1 | 1 |
| `lib/domain/` importa de outro módulo de `lib/` | 12 | 10 |
| `components/ui/` importa de `lib/<assunto>` | 18 | 10 |
| Arquivo com prefixo `_` importado de fora do módulo | 70 | 51 |

Detalhe das arestas:

1. `lib/` para `app/` ou `components/`: `app/lib/trecho/useAplicacaoSubmit.ts` importa a action de `app/(operacao)/aplicacoes/actions`. `app/lib/shell/contexto.ts` importa 3 tipos de `components/shell/`. `app/lib/home/schema.ts` importa um tipo de `components/ui/KpiCard`.
2. `components/` para `app/`: `app/components/fichas/GradeSidebar.tsx` e `app/components/fichas/GradeActionBar.tsx` importam `app/(operacao)/fichas/actions`.
3. `lib/domain/` para `lib/hooks/`: `app/lib/domain/geo_audit.ts` importa tipo de `lib/hooks/useGeoCaptura`.
4. `lib/domain/` para outro módulo de `lib/`: nenhum dos 12 imports vai para `queries` ou `actions`. Os arquivos são `ensaio_catalogo.ts`, `carga/faixas_aplicacao.ts`, `sondagem/planilha.ts`, `sondagem/laboratorio.ts`, `ficha_catalogo/_types.ts`, `ficha_catalogo/_helpers.ts`, `obra/escolha.ts`, `ciclo_vida_pavimento/compute_checklist.ts`, `ciclo_vida_pavimento/etapas_macro.ts` e `regras/lab_R11_R44.ts`, todos em `app/lib/domain/`.
5. `components/ui/` para `lib/<assunto>`: 10 componentes, entre eles `VisorQr`, `Dropzone`, `QrScanner`, `FormPanel` e `CadastroFlutuante`. Os alvos são sobretudo infraestrutura (`lib/hooks`, `lib/offline`, `lib/maplibre`, `lib/theme`).
6. Prefixo `_` usado fora do módulo: por exemplo `lib/domain/ficha_catalogo/_types`, `_helpers`, `_faixas` e `_rotulos` usados por `components/fichas/`, `lib/ficha/` e `lib/export/pdf/`. Também `lib/admin/_shared`, usado por `lib/platform/master.ts` e `lib/insumo/actions.ts`.

| Item | Prioridade | Recomendação |
|---|---|---|
| `lib/` e `components/` importando de `app/` | P1 | Mover as actions compartilhadas para `lib/<módulo>/actions.ts`, como a regra pede. |
| `lib/domain/` importando de outros módulos | P2 | Passar o dado por parâmetro ao tocar o arquivo. |
| `components/ui/` com assunto de negócio | P2 | Mover para `components/<módulo>/` os que importam domínio. |
| Prefixo `_` usado fora | P2 | Promover para `schema.ts` ou `queries.ts` ao tocar. |
| Sem teste de import | P1 | Criar teste que leia os imports e falhe nas setas que sobem. |

### Testes pulados

Há 11 pulos condicionais. Nenhum pulo é incondicional.

| Arquivo | Condição do pulo |
|---|---|
| `app/lib/__tests__/backup_servidor_proprio.test.ts` | sem `bash` |
| `app/lib/__tests__/gerar_env_ca_extra.test.ts` | sem `bash` ou `openssl` |
| `app/lib/admin/__tests__/tenant_criar_cliente_banco.test.ts` | exige `TESTE_BANCO_CLIENTE=1` e `DATABASE_URL_ADMIN` |
| `app/lib/admin/__tests__/usuario_link_senha_banco.test.ts` | exige `TESTE_BANCO_CLIENTE=1` e `DATABASE_URL_ADMIN` |
| `app/lib/domain/malha/__tests__/marcos.test.ts` | exige `MALHA_KMZ_REAL` |
| `app/scripts/__tests__/superficie-carga.test.ts` | exige `SUPERFICIE_TESTE_GRANDE=1` |
| `app/scripts/__tests__/superficie-fluxo.grande.test.ts` | exige `SUPERFICIE_TESTE_GRANDE=1` |
| `app/scripts/__tests__/topografia-fluxo.grande.test.ts` | exige `TOPOGRAFIA_TESTE_GRANDE=1` |
| `app/lib/db/__tests__/sql-builder.integration.test.ts` | exige `PG_TEST_URL` |
| `app/lib/neon/__tests__/storage.r2.integration.test.ts` | exige `STORAGE_S3_*` |
| `e2e/casos/12-versao-nova.spec.ts` | exige `E2E_VERSAO_NOVA=1` |

Todos ficam fora da verificação padrão do GitHub, porque as variáveis não existem lá.

| Item | Prioridade | Recomendação |
|---|---|---|
| Testes contra banco real pulados (`tenant_criar_cliente_banco`, `usuario_link_senha_banco`) | P1 | Rodar no job `acesso`, que já tem banco. |
| Testes de carga grande | P2 | Rodar sob demanda, antes de mudar o motor de superfície ou topografia. |

Para a suíte, o repositório tem 1249 arquivos `.test` ou `.spec`, sendo 1163 em `app/**/__tests__`.

## Limites de comportamento

| Limite | Efeito | Fonte |
|---|---|---|
| Limite de taxa por usuário é em memória | vale por instância; com mais de uma instância o limite se divide | `app/lib/rate-limit.ts` |
| Espera de login libera a tentativa se o banco falhar | a proteção cai junto com o banco | `app/lib/neon/espera-login.ts` |
| Cópia diária não cobre arquivos enviados | fotos e anexos sem cópia automática | `docs/backup.md` |
| Cópia não guarda segredos | perder `CONTA_EMAIL_PEPPER` ou `BETTER_AUTH_SECRET` invalida contas | `docs/backup.md` |
| Plano `free` no `render.yaml` | a hospedagem pode pausar o serviço | `render.yaml` |
| Migração sem passo de reversão | desfazer exige ponto de restauração | `docs/atualizacao.md` |

| Item | Prioridade | Recomendação |
|---|---|---|
| Arquivos enviados sem cópia | P1 | Definir cópia ou replicação do bucket e registrar em `docs/backup.md`. |
| Limite em memória | P2 | Mover para o contador do banco se houver mais de uma instância. |
| Plano `free` em produção | P2 | Trocar de plano antes de operar com cliente pagante. |

## Conformidade de privacidade

O texto de privacidade diz que os dados de motorista e de localização são anonimizados depois do prazo definido pelo cliente (`app/lib/lgpd/textos/privacidade.ts`). A migration `0256` faz isso com as cargas: posição do celular e contato do motorista (veja [`05-acesso-e-privacidade.md`](05-acesso-e-privacidade.md)). Os Termos ainda marcam a medida como "Em implantação" (`app/lib/lgpd/textos/termos.ts`, Anexo I).

| Item | Prioridade | Recomendação |
|---|---|---|
| Texto dos Termos diz "Em implantação" | P2 | Atualizar o Anexo I depois da aprovação do responsável. |
| A foto carimbada fica depois do prazo e pode mostrar a posição | P2 | Decidir se a foto também sai no fim do prazo. |
| Cópia de segurança guarda o dado apagado até expirar | P2 | Definir por quanto tempo a cópia fica e dizer isso na política. |

> **Revisão do responsável:** definir quais prazos valem por finalidade.

## Como repetir as medições

| Medida | Comando |
|---|---|
| Linhas por arquivo | `git ls-files` filtrado por `.ts`, `.tsx`, `.mjs`, `.js`, `.sh`, sem testes, passado a `wc -l` |
| Pulos de teste | `git grep -nE "skipIf\|describe\.skip\|test\.skip"` |
| Gatilhos de auditoria | `grep -rhiE "execute (function\|procedure) public\.fn_auditoria" db/migrations \| wc -l` |
| Migrações | `ls db/migrations` |
