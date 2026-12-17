# Banco de dados

Postgres 17 com PostGIS. Em instalação: o do serviço contratado ou o contêiner `postgis/postgis:17-3.5` da pilha de servidor próprio. Localmente, para desenvolver e testar: o mesmo contêiner.

## Duas camadas de SQL

| Arquivo | Papel | Roda |
|---|---|---|
| `db/bootstrap/00_plataforma_shim.sql` | Chão de plataforma: papéis `anon`, `authenticated`, `service_role`, `authenticator`; esquemas `auth`, `storage`, `extensions`; funções `auth.uid()`, `auth.jwt()`, `auth.role()`; tabelas mínimas `auth.users`, `storage.buckets`, `storage.objects`; extensões `pgcrypto`, `uuid-ossp` e `postgis` | Sempre antes das migrations; é idempotente |
| `db/migrations/0001_base.sql` | O banco do aplicativo: extensões `btree_gist` e `pg_trgm`, o esquema `public` completo (tabelas, tipos, funções, gatilhos, políticas de acesso, permissões), as políticas de `storage.objects`, as linhas de referência e os privilégios padrão | Uma vez, em banco novo |
| `db/migrations/0176_ver_relatorios.sql` | "Ver relatórios" da matriz de permissões no banco: políticas restritivas de leitura sobre fichas de ensaio, indicadores de qualidade e o quadro de não conformidades, e as funções `pode_ver_relatorios` e `pode_ver_relatorios_obra_ids` | Uma vez, depois da base |

O chão fica separado porque, num provedor gerenciado, os papéis, o login e o armazenamento vêm da plataforma dele. O shim só os imita onde o provedor não os dá (servidor próprio, banco local, banco de teste).

Linhas de referência na base: `ligante`, `limite_campo_regra`, `material_petreo_padrao` e os cinco registros de `storage.buckets`. As linhas entram com os gatilhos de auditoria desligados, para não gerar histórico de auditoria.

## Como o `migrate.sh` trabalha

```bash
db/tools/migrate.sh "postgresql://usuario:senha@host/banco"
```

1. Confere a pasta `db/migrations` sem tocar no banco (regras abaixo).
2. Aplica o shim.
3. Garante a tabela de registro `supabase_migrations.schema_migrations` (colunas `version`, `name`; versão no formato `NNNN`).
4. Compara cada arquivo com o registro, versão e nome, antes de aplicar qualquer um.
5. Aplica as pendentes em ordem; cada uma aplica e registra na mesma transação. Se falhar, nada daquela migration fica no banco e o script para.

Opção `--dry-run`: não aplica o shim, não cria o registro, não aplica nada. Só lê o banco e imprime o que seria aplicado.

O script precisa de `psql` no `PATH` (versão 17 de preferência; a 16 funciona para arquivos `.sql`).

### Numeração e registro

- A base é `0001_base.sql`. A primeira migration depois dela tem de ser a `0176` (já existe: `0176_ver_relatorios.sql`) e as seguintes seguem sem lacuna: `0177`, `0178`, `0179`, `0180`, `0181`, `0182`, `0183`, `0184`, `0185`, `0186`, `0187`, `0188`, `0189`, `0190`, `0191`, `0192`, `0193`, `0194`, `0195`, `0196`, `0197`, `0198`, `0199`, `0200`, `0201`, `0202`, `0203` e `0204` (já existem: `0203_cadastro_eixo.sql`, `0204_aplicacao_reabrir_e_cadastro_do_gestor.sql`, `0177_projeto_nome_unico.sql`, `0178_ensaio_ver_relatorios.sql`, `0179_auditoria_leitura.sql`, `0180_lote_fp_tabela_propria.sql`, `0181_evento_acesso.sql`, `0182_ficha_decisao.sql`, `0183_ficha_exclusao_so_admin.sql`, `0184_restaurar_versao_localizacao.sql`, `0185_auditoria_vinculo_com_cliente.sql`, `0186_evento_acesso_bloqueio_convite.sql`, `0187_registrar_aplicacao_apontador_fiscal.sql`, `0188_espera_crescente_login.sql`, `0189_foto_aplicacao_autor.sql`, `0190_vinculo_projeto_atomico.sql`, `0191_administrador_atomico.sql`, `0192_limpeza_diaria_protecao_acesso.sql`, `0193_evento_acesso_so_aplicativo.sql`, `0194_ultimo_administrador_ativo.sql`, `0195_ultimo_administrador_regra_unica.sql`, `0196_bloqueio_exige_motivo.sql`, `0197_vw_aplicacao_lote.sql`, `0198_obra_contrato.sql`, `0199_envio_unico_aplicacao.sql`, `0200_aplicacao_aberta_de_outro_dia.sql`, `0201_faixas_numeradas.sql`, `0202_aplicacao_faixas.sql`). A próxima a criar é a `0205`.
- Trilha de acesso: os quatro registros que dependem do serviço de login (link de senha, bloquear, liberar, revogar convite) só o aplicativo grava (`registrar_evento_acesso_app`, `0193`, sem `execute` para `authenticated` nem `anon`); a action passa o autor e o cliente que vêm da sessão. Se o efeito falha depois do registro, a action grava o evento "não concluído". Rebaixar um administrador exige que sobre outro que consegue entrar (conta não cancelada, não bloqueada, com senha ou sessão): o banco lê `neon_auth` (`0194`) e, sem esse esquema, recusa com `55000`. Desde a `0195` a mesma regra vale para rebaixar, bloquear e cancelar a conta: `exigir_outro_administrador_que_entra(alvo)` (interna, sem `execute` para `authenticated` nem `anon`) toma a trava por cliente e recusa com `22023` se o alvo é administrador e não sobra outro que entre; sem ler o login, `55000` (só para alvo administrador; cancelar conta comum não depende do login). Quem chama é a transação do ato (bloquear e cancelar, pela conexão do dono do banco; rebaixar, dentro de `definir_administrador_cliente`). A frase de recusa é uma só (`fraseUltimoAdministrador`, `app/lib/acesso/ultimo_administrador.ts`). Desde a `0196` (DECISÃO-222) o evento `usuario_bloqueado` exige justificativa (texto, até 500 caracteres) também dentro de `registrar_evento_acesso_app`: sem ela, `22023`, depois das conferências de quem pode (quem não pode segue vendo `42501`); liberar e os eventos "não concluído" não exigem.
- Regra de aplicação: o script lê a pasta em ordem e aplica só as versões que o registro do banco ainda não tem. Em banco novo aplica a `0001` e a `0176`. Em banco que já tem a `0001`, aplica só a `0176` e as seguintes.
- Versões `0002` a `0175` são uma faixa reservada. Um arquivo nessa faixa faz o script abortar sempre ("faixa reservada").
- Versão repetida na pasta ou lacuna na sequência: o script aborta.
- Versão registrada no banco com nome diferente do arquivo: o script aborta e mostra os dois nomes. Nenhuma migration é aplicada.
- Única exceção: a versão `0001`, quando o registro do banco tem todas as versões de uma numeração anterior, de `0001` a `0175` (os números `0094` e `0156` nunca existiram nela e não são exigidos). É o estado de um banco montado por aquela numeração. O script imprime `base considerada aplicada` e segue com as migrations `0176` em diante. Se faltar qualquer outra versão da faixa, a exceção não vale e o script aborta. O registro existente não é reescrito.

Em banco novo (registro vazio), o script aplica a base, registra `0001`/`base` e depois aplica `0176` em diante.

O teste `db/tests/migrate_registro_test.sh` cobre essas regras em bancos descartáveis. Ele recebe a URL do servidor **sem nome de banco** e precisa de `psql`:

```bash
db/tests/migrate_registro_test.sh postgresql://postgres:senha@127.0.0.1:5432
```

Há um exemplo completo, com `docker run`, no cabeçalho do próprio arquivo.

### Conferir uma instalação antes de atualizar

Num banco que já recebeu migrations, veja o que seria aplicado sem aplicar (`docs/atualizacao.md`):

```bash
db/tools/migrate.sh --dry-run "postgresql://usuario:senha@host/banco"
```

Saída esperada com nada pendente:

```
migrate: dry-run: nada será aplicado nem gravado.
migrate: dry-run: 0 migration(s) seriam aplicada(s).
```

Com uma migration pendente (por exemplo `0177_x.sql`), aparece também `→ 0177_x (dry-run: seria aplicada)` e a última linha diz `1 migration(s)`. Num banco montado pela numeração anterior, aparece ainda a linha `base considerada aplicada`. Qualquer aborto é motivo para parar e não aplicar.

## Como criar a próxima migration (`0177` e as seguintes)

1. Crie `db/migrations/0205_<assunto>.sql` (a seguinte é `0206`, e assim por diante). Número sequencial, sem pular, sem editar migration já aplicada, nunca na faixa `0002`–`0175`.
2. Escreva SQL idempotente quando for razoável (`if not exists`). Sem comentário de histórico: diga só o que o objeto faz.
3. Toda função nova que uma política ou o aplicativo chama precisa de `grant execute ... to authenticated` na própria migration. Objeto novo nasce sem `SELECT` para `anon` e sem `EXECUTE` para `PUBLIC` (privilégios padrão da base).
4. Tabela nova de cliente: `tenant_id`, `enable row level security`, política de leitura e de escrita, e casos novos na suíte de acesso (próxima seção).
5. Lista de valores que também existe no código (CHECK, enum): crie ou atualize o teste de paridade (veja `docs/desenvolvimento.md`). Os testes leem `db/migrations/0001_base.sql` pelo helper `app/lib/__tests__/base_sql.ts`; se uma migration `0176` ou posterior redefinir a lista, aponte o teste para ela (modelo: `app/lib/__tests__/ver_relatorios_paridade_sql.test.ts`, que lê a `0176`).
6. Rode o banco local do zero e a suíte de acesso (`CONTRIBUTING.md`).

## Cadastro rodoviário: eixos (`0203`)

- Tabelas `eixo`, `eixo_snv` e `dispositivo`, todas com `tenant_id`, `projeto_id` e RLS. Leitura: cliente e concessões do usuário. Escrita em `eixo` e `dispositivo`: administrador do cliente, com a trava restritiva do leitor (padrão de `malha_marco`). `eixo_snv` é derivada: só a função de geração grava.
- `cadastro_km_snv(projeto, rodovia, km_conc)` e `cadastro_km_conc(projeto, trecho_snv, km_snv)`: `stable`, `security invoker`, leem `malha_marco` pela RLS do usuário. Interpolam entre dois marcos vizinhos do mesmo trecho SNV; fora do alcance, sem linha (a primeira) ou nulo (a segunda). As mesmas regras estão em `app/lib/domain/cadastro/km.ts`.
- `cadastro_gerar_eixos_principais(projeto)`: `security definer`, só administrador do cliente (`is_tenant_admin()`), `42501` para os demais; devolve `(criados, atualizados)`. Cria um eixo `PS` por rodovia e UF com pelo menos dois marcos, com código como `BR999BA-PS`, e refaz as partes por trecho SNV. Repetir atualiza a geometria e as partes, sem duplicar. Duas grafias de rodovia que geram o mesmo código param a função com `23505`.
- `execute` das três funções só para `authenticated`.

## Aplicação: quem fecha, reabertura e cadastro manual (`0204`)

- `pode_gerir_aplicacao(obra)` e `pode_gerir_aplicacao_obra_ids()`: administrador do cliente, `owner`, `admin` ou `gestor` da obra (mesma regra de `pode_conferir_descarga`). Apontador, fiscal da usina, operador e leitor não. `pode_fechar_aplicacao(aplicacao)`: quem a abriu (se registra na obra), o gestor e o administrador. Todas `security definer`, `search_path = public`, `execute` só para `authenticated`.
- Cadastro manual de aplicação: o `insert` em `aplicacao_cbuq` (e em `trecho`) é só de quem gere a aplicação, travado na política restritiva do leitor. `fn_sync_aplicacao_cbuq` (`security invoker`, mesma assinatura) manda o cadastro de quem não gere para `aplicacao_pendente` e devolve `pendente: true`; o `id` do envio é o `id` da pendência (reenvio não duplica).
- `aplicacao_pendente`: `tenant_id`, `obra_id`, `payload`, `status` (`pendente`, `aceita`, `descartada`), quem e quando decidiu e a justificativa. RLS: o autor lê as próprias, o gestor lê as da obra; insere só quem registra aplicação na obra, sempre `pendente`; ninguém altera ou apaga direto. Com trilha de auditoria.
- `resolver_aplicacao_pendente(id, decisao, justificativa)` (`security definer`): só quem gere a aplicação; `aceitar` ou `descartar`, justificativa obrigatória, uma decisão por pendência. Aceitar cria trecho e aplicação com o autor original e confere o período de medição (`PM001`).
- `reabrir_aplicacao(aplicacao, justificativa)` (`security definer`): só quem gere a aplicação; justificativa obrigatória (`23514`); só aplicação fechada que veio da descarga; respeita o período de medição (`PM001`). Grava `reaberta_em`, `reaberta_por` e `justificativa_reabertura` (trigger de auditoria guarda o antes e o depois). Reabrir pode dar `23P01` se o criador já tem outra aberta no mesmo trecho, camada e faixas.
- Aplicação fechada não muda área, espessura, data, trecho, faixas, camada nem motivo: só reabrindo (`23514`). `fechar_aplicacao_descarga(aplicacao, area)` mantém a assinatura e passa a usar `pode_fechar_aplicacao`.

## Cadastro rodoviário: greide (`0205`)

- Tabelas `eixo_greide_piv` e `eixo_perfil`, com `tenant_id`, `projeto_id` e RLS. Leitura: cliente e concessões do usuário. `eixo_greide_piv`: escrita do administrador do cliente, com a trava restritiva do leitor. `eixo_perfil` é derivada: só a função de carga grava (nenhum `insert`, `update` ou `delete` para `authenticated`).
- A medida (`km_piv`, `km`) é o km SNV; as duas tabelas têm `trecho_snv` e a chave leva o trecho (o km SNV recomeça a cada trecho). A conversão com o km da concessão é de `cadastro_km_snv` e `cadastro_km_conc` (`0203`).
- Gatilho `fn_eixo_greide_piv_derivar()` (antes de inserir ou alterar o PIV, `security invoker`): confere que o eixo é do mesmo cliente e da mesma concessão do PIV e que o `trecho_snv` existe em `eixo_snv` do eixo (`23514` se não) e refaz `km_pcv`, `km_ptv`, `tipo_curva` e `valor_k`. K = comprimento / valor absoluto da diferença de rampas.
- Gatilho `fn_malha_cota_marca_perfil()` (depois de inserir, alterar ou apagar em `malha_cota`, `security definer`, caminho de busca fixo): marca como `desatualizado` os pontos `malha_cota` de todos os eixos da mesma rodovia na concessão, em qualquer UF (outra rodovia não é marcada; marco já apagado: a concessão toda). Sem `execute` para ninguém além do dono.
- Gatilho `fn_malha_marco_marca_perfil()` (depois de alterar `malha_marco`, só quando mudam `km`, `rodovia`, `atributos -> 'km_snv'` ou `atributos -> 'trecho_snv'`, cláusula `when` do gatilho `trg_malha_marco_marca_perfil`; `security definer`, caminho de busca fixo): marca a rodovia inteira do marco, a antiga e a nova se a rodovia mudou, em qualquer UF. Outro campo do marco não dispara. Sem `execute` para ninguém além do dono.
- `cadastro_carregar_perfil(eixo)`: `security definer`, só administrador do cliente; confere cliente e concessão do eixo (`42501`) e que o eixo é `PS`, `PC` ou `PD` (`23514`); refaz os pontos da fonte `malha_cota` a partir das cotas dos marcos, com trecho e km SNV de `cadastro_km_snv` (marco sem eles fica fora; a topografia de projeto vale mais que o modelo digital quando o marco tem as duas); devolve o número de pontos. Repetir não duplica.
- `cadastro_greide_celula(eixo, trecho_snv, km_ini, km_fim, comp_m, fonte)`: `stable`, `security invoker`; km em km SNV do trecho; devolve cota inicial e final, rampa média, rampa máxima e curva da célula. Dois pontos do perfil a mais de 0,2 km um do outro não são ligados: sem cota interpolada entre eles e, se a célula toca o intervalo, sem rampa média e sem rampa máxima. Sem linha se o eixo não é do cliente de quem chama. As mesmas regras estão em `app/lib/domain/cadastro/greide.ts`, com os mesmos casos de referência (`app/lib/__tests__/cadastro_paridade_sql.test.ts`).
- `execute` das duas funções públicas só para `authenticated`; as duas de gatilho sem `execute` para `anon` e `authenticated`.

## Suíte de acesso (RLS)

`db/tests/rls_isolation_test.sql` roda em transação e termina com `ROLLBACK`. Cada caso numerado (`C...`) simula uma identidade pelas variáveis `request.jwt.claims` e confere o que ela lê e escreve. O script termina com erro se houver qualquer falha. Resultado esperado hoje: `Todos os 880 casos PASSaram.`

Em Windows e macOS (Docker Desktop):

```bash
cd app
npm run db:local:up && npm run db:local:reset && npm run db:local:migrate
npm run test:rls:local
```

Em Linux, os comandos equivalentes estão em `CONTRIBUTING.md`. Sem Docker, num PostGIS comum: `db/tools/migrate.sh <url>` e depois `psql <url> -v ON_ERROR_STOP=1 -f db/tests/rls_isolation_test.sql`.

## Primeira empresa de uma instalação nova

Depois do `migrate.sh` e com as tabelas do login (`neon_auth`) criadas pelo serviço de login, o banco ainda não tem empresa nem administrador. O comando `npm run instalacao:criar` (`app/scripts/criar-instalacao.ts`, lógica em `app/lib/instalacao/primeira.ts`) cria a primeira empresa, a concessão, o administrador e, se a instalação ainda não tem administrador da plataforma ativo, o administrador da plataforma, pela conexão do dono. Uso, opções e regras: `docs/publicacao.md`, seção "Primeira empresa e primeiro administrador". Ele não cria as tabelas do login nem altera o esquema.

Teste de integração, num servidor com Docker e os contêineres do ambiente de desenvolvimento (cria e apaga só bancos `est_o5_*`):

```bash
db/tests/instalacao_primeira_test.sh
```

Ele monta um banco com `migrate.sh` e um stand-in do serviço de login (`db/tests/fixtures/neon_auth_standin.sql`, só para teste), roda o comando de verdade (criação, repetição, `--dry-run`, recusas) e confere o resultado por SQL, inclusive o uso pela RLS (`db/tests/instalacao_usavel_test.sql`, com claims de JWT simulados). Fica fora da suíte de acesso e do `vitest` porque precisa de Docker e leva cerca de 25 segundos; rode ao mexer em `app/lib/instalacao/`, em `app/lib/neon/usuarios.ts` ou nas tabelas `tenant`, `projeto`, `app_user`, `projeto_membership` e `platform_admin`. Os nomes de contêiner, rede e volume que ele espera estão no cabeçalho do arquivo.

## Tabelas do login em servidor próprio

Com login gerenciado, o esquema `neon_auth` pertence ao provedor. Em servidor próprio quem o cria é o serviço `auth/`, com SQL versionado em `auth/migracoes/` (aplicado por `npm run migrar` do serviço, registro em `neon_auth._migracoes`). Não é migration numerada do produto: colidiria com o esquema do provedor no caminho gerenciado. `auth/test/schema.test.mjs` compara o SQL com o que o Better Auth exige. O shim (`00_plataforma_shim.sql`) só instala o PostGIS se ele ainda não existir; sem superusuário e sem PostGIS ele para dizendo o que fazer.

## Scripts fora das migrations

`db/integracao/` guarda SQL que não é migration: roda à mão, como dono do banco. Detalhes em `db/integracao/README.md`.
