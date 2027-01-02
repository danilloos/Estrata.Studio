# Banco de dados

Postgres 17 com PostGIS. Em instalação: o do serviço contratado ou o contêiner `postgis/postgis:17-3.5` da pilha de servidor próprio. Localmente, para desenvolver e testar: o mesmo contêiner.

## Duas camadas de SQL

| Arquivo | Papel | Roda |
|---|---|---|
| `db/bootstrap/00_plataforma_shim.sql` | Chão de plataforma: papéis `anon`, `authenticated`, `service_role`, `authenticator`; esquemas `auth`, `storage`, `extensions`; funções `auth.uid()`, `auth.jwt()`, `auth.role()`; tabelas mínimas `auth.users`, `storage.buckets`, `storage.objects`; extensões `pgcrypto`, `uuid-ossp`, `postgis` e `postgis_raster` | Sempre antes das migrations; é idempotente |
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

- A base é `0001_base.sql`. A primeira migration depois dela tem de ser a `0176` (já existe: `0176_ver_relatorios.sql`) e as seguintes seguem sem lacuna, uma depois da outra. A próxima a criar é a seguinte à última de `db/migrations/` (olhe a pasta; este texto não guarda o número para não envelhecer).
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

## Como criar a próxima migration

1. Crie `db/migrations/<próximo número>_<assunto>.sql`, em que o próximo número é o seguinte ao da última migration de `db/migrations/`. Número sequencial, sem pular, sem editar migration já aplicada, nunca na faixa `0002`–`0175`.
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

- `pode_gerir_aplicacao(obra)` e `pode_gerir_aplicacao_obra_ids()`: administrador do cliente, `admin` ou `gestor` da obra (mesma regra de `pode_conferir_descarga`). Apontador, fiscal da usina, operador e leitor não. `pode_fechar_aplicacao(aplicacao)`: quem a abriu (se registra na obra), o gestor e o administrador. Todas `security definer`, `search_path = public`, `execute` só para `authenticated`.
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
- A `0206` mudou parte disto (rampas calculadas, escrita por função, recarga automática no lugar da marca de desatualizado): ver a seção seguinte. Os gatilhos `fn_malha_cota_marca_perfil()` e `fn_malha_marco_marca_perfil()` já não existem.

## Cadastro rodoviário: perfil da rodovia, banco (`0206`)

- **Rampa calculada.** `rampa_entrada_pct` e `rampa_saida_pct` não são mais dado de entrada: `fn_greide_recalcular(eixo, trecho, cenario)` as refaz a partir do km e da cota dos vizinhos vigentes do mesmo eixo, trecho SNV e cenário: `(cota_depois - cota_antes) / ((km_depois - km_antes) x 1000) x 100`, 4 casas. Primeiro ponto sem rampa de entrada, último sem rampa de saída. Gatilho `trg_eixo_greide_piv_recalcular` (depois de inserir, apagar ou alterar eixo, trecho, cenário, km, cota ou fim de vigência) recalcula os vizinhos; o valor enviado num `insert` é jogado fora. A constraint `eixo_greide_piv_curva_rampas` caiu (a curva em ponta não tem as duas rampas); a regra "curva só com vizinho dos dois lados" vive em `fn_greide_validar_curvas` e vale na gravação por lote. A `0206` recalcula as linhas vigentes que já existiam; linha histórica (`vig_fim` preenchido) fica como estava.
- **Escrita só por função.** `insert`, `update` e `delete` em `eixo_greide_piv` saem de `authenticated` (a leitura e a política de leitura ficam). O caminho é:
  - `cadastro_greide_gravar(eixo, trecho_snv, cenario, pontos jsonb, justificativa) returns jsonb`: lote tudo ou nada, upsert por km no ponto vigente; `pontos` é `[{"km":, "cota":, "comp_curva_m":}]`. Qualquer linha inválida recusa o lote (`23514`, mensagem `Linhas inválidas; nada foi gravado. linha N: motivo; ...`, `detail` com `[{"linha":N,"motivo":"..."}]`). Devolve `inseridos`, `alterados`, `sem_mudanca` e os `pontos` do trecho e cenário já recalculados.
  - `cadastro_greide_remover_ponto(eixo, trecho_snv, cenario, km, justificativa) returns jsonb`: apaga o ponto vigente (`23514` se não existe); devolve `removidos` e os `pontos`.
  - Ambas: `security definer`, caminho de busca fixo; só administrador do cliente (`is_tenant_admin()`, `42501`), eixo do cliente e da concessão do usuário (`42501`); justificativa aparada de 5 a 500 caracteres (`22023`, `22001`); cenário válido (`22023`); trecho existe no eixo (`23514`); km dentro do trecho (limites de `eixo_snv`). Cada gravação boa deixa uma linha em `auditoria` (`acao = 'EVENTO'`, `entidade_tipo = 'eixo_greide'`, quem, o quê e a justificativa); essa tabela não aceita `insert`, `update` nem `delete` de `authenticated`.
  - `cadastro_perfil_marcos_fora(eixo) returns table (trecho_snv, km_snv, km_marco_usado, km_marco_fora, cota_m_fora)`: `stable`, `security invoker`; lista os marcos deixados de fora do perfil porque outro marco de menor km ocupa o mesmo trecho e km SNV (a carga aceita esse caso e usa o de menor km). Calculada na hora, sem tabela; vazia se não há repetição ou se o eixo não é visível a quem chama. Usa `fn_perfil_pontos_marco(eixo)` (também `security invoker`, com `execute` para `authenticated`).
  - Funções internas (sem `execute` para ninguém de fora): `fn_greide_conferir`, `fn_greide_validar_curvas`, `fn_greide_pontos`, `fn_greide_recalcular`, `fn_eixo_greide_piv_recalcular`.
- **Recarga automática do perfil.** `cadastro_carregar_perfil(eixo)` mantém o contrato da `0205` (agora sobre `fn_perfil_carregar_eixo`, que tem trava por eixo). Os gatilhos `trg_malha_cota_recarregar_ins/_upd/_del` e `trg_malha_marco_recarregar_upd` são `for each statement` (uma recarga por comando, não por linha) e chamam `fn_perfil_recarregar(projeto, rodovias)`: recarrega os eixos `PS`, `PC` e `PD` das rodovias afetadas, só da concessão afetada. No marco só mudança de `km`, `rodovia`, `km_snv` ou `trecho_snv` dispara (rodovia antiga e nova); desde a `0208`, incluir e apagar marco também dispara (ver a seção da `0208`). Se a recarga falha, o comando inteiro é desfeito. A coluna `desatualizado` continua, e nenhum caminho do banco a marca mais. Fora da recarga: mudar `eixo.rodovia` ou `eixo.uf`, eixos `MD`, `ME`, `RA` e `AC` (não têm perfil carregado), `truncate` e restauração com `session_replication_role = replica`.
- **Leitura por trecho** (a tela usa o que a `0205` já entrega): trechos do eixo em `eixo_snv` por `ordem`; terreno em `eixo_perfil` (filtrar eixo, trecho e `fonte`); greide por cenário em `eixo_greide_piv` (`vig_fim is null`). Célula que cruza a emenda: `cadastro_greide_celulas(eixo, km_conc_ini, km_conc_fim, comp_m, fonte)` devolve uma linha por trecho SNV tocado, cortada nos limites do trecho (o `comp_m` real é repartido pela proporção do km).
- `execute` das três funções públicas só para `authenticated`.

## Cadastro rodoviário: topografia no perfil (`0207`)

- **Colunas novas em `eixo_perfil`:** `ponto geometry(Point, 4326)` (coordenada do ponto levantado) e `limite_m numeric(6,1)` (distância máxima ao eixo com que foi aceito). Só a fonte `topografia` as preenche; nas outras são nulas (CHECK `eixo_perfil_topografia_ponto_check`, `not valid`).
- `cadastro_topografia_conferir(projeto_id, eixo_id, pontos jsonb, fuso int, hemisferio text, limite_m numeric default 30) returns table (indice, km_conc, km_snv, trecho_snv, distancia_m, aceito, motivo, ja_existe)`: só leitura, uma linha por ponto de entrada (`indice` conta a partir de 1); `ja_existe` é verdadeiro quando já há ponto da topografia naquele eixo, trecho e km (o ponto será descartado). Os números `acrescentados` e `ja_existentes` da gravação saem da mesma conta.
- `cadastro_topografia_gravar(projeto_id, eixo_id, pontos jsonb, fuso int, hemisferio text, justificativa text, fonte_ref text, datum_vertical text, dt_levantamento date, limite_m numeric default 30) returns jsonb`: **só acrescenta** (regra "terreno primitivo travado, carga só acrescenta"): grava só os pontos cujo eixo, fonte `topografia`, trecho SNV e km ainda não existem; ponto em km já gravado é descartado e contado, e as linhas antigas não mudam. No mesmo lote, pontos em km novo continuam virando uma linha com a média. Nunca toca `malha_cota`. Devolve `total`, `aceitos`, `gravados` (linhas), `acrescentados`, `ja_existentes`, `recusados`, `mediados`, `pontos_em_media`, `substituidos` (sempre 0, mantido por compatibilidade), `recusados_lista` (até 1000) e `recusados_lista_cortada`. O terreno primitivo é travado no banco (ver "Trava do terreno primitivo" abaixo).
- **Greide sem "Existente" (migration `0213`).** `eixo_greide_piv.cenario` aceita só `PLANEJADO` (padrão) e `EXECUTADO`; `fn_greide_conferir` recusa `EXISTENTE`. O cenário do eixo (`eixo.cenario`) não muda; `cadastro_greide_celula` não mudou (lê o greide do mesmo cenário do eixo): o eixo `EXISTENTE` não tem greide e a curva da célula sai "nao". A migration recusa ser aplicada, com mensagem clara, se já houver ponto de greide `EXISTENTE`.
- **Obras de arte (migration `0213`).** `obra_arte.extensao_m numeric(8,2)`: ponte e viaduto exigem nome e extensão maior que zero; passarela é opcional. `cadastro_obras_arte_gravar` recebe `extensao_m` em cada item; `cadastro_perfil_obras` devolve `(obra_id, nome, tipo, km_snv_ini, km_snv_fim, extensao_m)`.
- `pontos` é `[{"n": norte_m, "e": leste_m, "cota": cota_m}]` em UTM SIRGAS 2000 (hemisfério `S` ou `N`; fuso 18 a 25 no sul e 18 a 22 no norte); a conversão é do banco. O km sai da coordenada, só na rodovia e UF do eixo (aresta marco a marco de até 0,2 km, como `sondagem_km_por_ponto`, mas sem escolher outra rodovia no cruzamento).
- Ponto a mais de `limite_m` do eixo, fora da malha ou sem km SNV sai da carga e é listado; não derruba o lote. Dado malformado (item que não é objeto, campo ausente, coordenada fora da faixa UTM, cota fora de `numeric(8,3)`) derruba o lote inteiro: `23514` com a lista no `detail` (JSON). Lote sem nenhum ponto aceito também é recusado (`23514`).
- Pontos aceitos no mesmo trecho e km SNV (km a 3 casas) viram UMA linha: média das cotas e coordenada do ponto mais próximo do eixo.
- Só administrador do cliente (`42501`), eixo da concessão informada e da concessão do usuário (`42501`), eixo `PS`, `PC` ou `PD` (`23514`), justificativa de 5 a 500 caracteres (`22023`, `22001`), referência do arquivo obrigatória (até 200 caracteres). A gravação escreve em `auditoria` (`entidade_tipo = 'eixo_perfil'`) um resumo, com o hash dos pontos; nunca os pontos.
- **Recálculo.** `fn_perfil_carregar_eixo` chama `fn_topografia_recalcular` no fim: refaz trecho e km SNV de cada ponto pela coordenada guardada. Ponto que passa do limite, sai da malha ou fica sem km SNV não é apagado: fica com o km antigo e `desatualizado = true`. Mudança só na posição do marco (`geom`) dispara o recálculo pelo gatilho `trg_malha_marco_topografia_upd`; o perfil das cotas dos marcos não é recarregado por isso. Desde a `0213` o recálculo **não apaga e não funde**: só atualiza `trecho_snv`, `km` e `desatualizado` das linhas que mudam (a cota e a posição ficam como foram medidas). Entre as linhas em dia que passam a cair no mesmo km vence a mais perto do eixo (empate: menor id), que recebe o km novo; as outras ficam no km antigo e `desatualizado = true`. Se o km antigo de uma linha que fica for o km novo de uma vencedora, o recálculo recusa tudo (`23514`, "O recálculo deixaria dois pontos medidos do terreno primitivo no mesmo km...") e nada muda. Para respeitar a chave única (eixo, fonte, trecho, km), as linhas que mudam de km passam antes por km + 5 000 000 dentro da mesma transação.
- **Trava do terreno primitivo (migration `0213`, gatilho `trg_eixo_perfil_trava_topografia`).** Linha de `eixo_perfil` com `fonte = 'topografia'` não é apagada (`23514`) e não muda `cota_m`, `ponto`, `fonte` (de ou para `topografia`), `fonte_ref`, `dt_levantamento`, `datum_vertical`, `precisao_m`, `eixo_id`, `tenant_id`, `projeto_id`, `id` nem `criado_em`. Podem mudar `trecho_snv`, `km`, `desatualizado`, `limite_m` e `atualizado_em` (o recálculo do km). A única exceção ao apagar é a exclusão em cascata do eixo (o eixo pai já não existe). A `malha_cota` e as outras fontes não são travadas. Troca de eixo futura terá de reendereçar o primitivo sem regravar — ainda não implementado.
- Internas, sem `execute` para ninguém de fora: `fn_topografia_km_por_ponto`, `fn_topografia_km_snv` (mesma conta de `cadastro_km_snv`, com busca por índice; um caso da suíte confere as duas), `fn_topografia_avaliar`, `fn_topografia_contexto`, `fn_topografia_recalcular`, `fn_malha_marco_recalcular_topografia`.
- A tela lê o terreno da topografia pedindo `p_fonte = 'topografia'` em `cadastro_greide_celulas` ou filtrando `eixo_perfil` por `fonte`; não há função nova de leitura.
- Medida: 25 000 pontos em 300 km de rodovia (3 000 marcos) levam cerca de 5 s na avaliação.

## Cadastro rodoviário: marco incluído ou apagado refaz o perfil (`0208`)

- Até a `0207`, incluir ou apagar um marco sem cota não refazia nada (só mudança de km, rodovia, km SNV, trecho SNV, posição ou cota). Decisão do dono: incluir e apagar marco também refazem o perfil do terreno (`malha_cota`) e o km da topografia das rodovias afetadas.
- Dois gatilhos novos em `malha_marco`, `trg_malha_marco_recarregar_ins` (depois de `insert`) e `trg_malha_marco_recarregar_del` (depois de `delete`), os dois `for each statement` com tabela de transição, chamando a função interna `fn_malha_marco_recarregar_perfil_ins_del()` (`security definer`, `search_path` fixo, sem `execute` para `public`, `anon` nem `authenticated`). Ela agrupa os marcos do comando por concessão e rodovia e chama `fn_perfil_recarregar` (a da `0206`): UMA recarga por eixo afetado, qualquer que seja o número de marcos do comando. Comando que não grava nem apaga linha não recarrega. Outra concessão ou outro cliente não é tocado.
- Se a recarga falha, o comando inteiro é desfeito (a inclusão ou o apagamento do marco não fica). Nenhuma função existente mudou; os gatilhos de update (`trg_malha_marco_recarregar_upd`, `trg_malha_marco_topografia_upd`) seguem como estavam (corrigir só a posição não recarrega o perfil dos marcos).
- Marco apagado ou incluído que abre vão de mais de 200 m, ou que desvia o eixo, deixa os pontos da topografia daquele trecho com `desatualizado = true`, com o km antigo; nenhuma linha é apagada. Incluir o marco de volta (ou apagar o que desvia) tira a marca.
- Custo: cada recarga do eixo refaz o perfil dos marcos e a topografia inteira do eixo. Com 3 000 marcos e 18 453 linhas de topografia (25 000 pontos de entrada), uma recarga leva cerca de 11 s (6 s o perfil dos marcos, 5 s a topografia); incluir 3 000 marcos num comando só (6 000 no fim) leva cerca de 22 s, e apagar 3 000 de uma vez, cerca de 13 s. Antes da `0208` a mesma inclusão levava 0,05 s, porque não refazia nada. Importar marcos em comandos pequenos, um por vez, paga uma recarga por comando.

## Cadastro rodoviário: recarga do perfil dos marcos mais rápida (`0209`)

- Só a consulta de `fn_perfil_pontos_marco` mudou (`create or replace`, mesma assinatura, `security invoker`, mesmo `search_path` e mesmos grants). Em vez de chamar `cadastro_km_snv` uma vez por marco (que lê todos os marcos da rodovia a cada chamada), a função busca os dois marcos vizinhos por índice em `(projeto_id, rodovia, km)`, a mesma busca de `fn_topografia_km_snv`. A busca fica dentro da função (e não numa chamada a `fn_topografia_km_snv`) porque esta não tem `execute` para `authenticated` e a tela chama `fn_perfil_pontos_marco` como o usuário, por `cadastro_perfil_marcos_fora`.
- O resultado não muda: mesmas linhas de `eixo_perfil`, km, cota, trecho e avisos de topografia (um caso da suíte compara a função nova com a da `0206` linha a linha).
- Medida (3 000 marcos com cota e 18 000 pontos de topografia): o perfil dos marcos caiu de cerca de 6,2 s para 0,04 s e a recarga do eixo, de cerca de 11,9 s para 5,7 s. Incluir 1 000 marcos num comando, com a `0208` ativa, caiu de cerca de 15,1 s para 6,5 s. O que sobra é quase só a topografia (cerca de 5,5 s, 18 000 pontos).

## Cadastro rodoviário: eixo e marcos propostos (`0210`)

- Duas tabelas novas guardam um eixo novo e marcos novos (um a cada 20 m) ao lado da malha em uso: `eixo_proposta` (um eixo por `codigo` em cada concessão, geometria `LineStringM` com o km na medida, `origem` com o nome do arquivo) e `malha_marco_proposta` (único por eixo proposto e km, com `km_snv` e `trecho_snv` opcionais). Nada em uso as lê: o perfil, a conversão de km e o mapa continuam na `malha_marco` e no `eixo`. Elas não têm gatilho, então gravar nelas não recarrega nenhum perfil.
- Acesso: `authenticated` lê (mesma regra de `eixo`: mesmo cliente e concessão do usuário) e `anon` não tem nada. O administrador do cliente carrega: insere e apaga na própria concessão (policies `*_insert` e `*_delete`, mesma expressão de `eixo_insert` e `eixo_delete`); os demais só leem. Ninguém atualiza (`authenticated` não tem `update`; carga errada se apaga e se carrega de novo). As três travas `leitor_sem_escrita_*` existem: insert e delete restritivas por `pode_escrever_projeto_ids()` e update com `false`.
- `eixo_proposta_comparar(p_projeto)` devolve, para cada marco em uso da concessão, o marco proposto mais próximo da mesma rodovia e UF: `km_atual`, `km_novo` e `afastamento_m` (metros sobre o elipsoide, com 1 casa). É `security invoker`, `stable`, e só `authenticated` executa. O vizinho mais próximo é escolhido pelo índice, em graus (`<->` sobre `geom`); a distância devolvida é calculada em metros. Com marcos a 20 m de passo os dois critérios dão o mesmo marco; só dois marcos propostos quase à mesma distância, em latitude alta, podem fazer a escolha diferir do critério em metros.
- Casos C1073 a C1080 na suíte de acesso.

## Cadastro rodoviário: preparo da virada do eixo (`0211`)

Preparo sem efeito visível: nenhuma tela, função em uso ou gatilho lê o que a `0211` acrescenta, exceto o pré-filtro da busca de km da sondagem (mesmo resultado).

- **Km anterior** (todas as colunas nulas, sem padrão e sem carga): `sondagem.km_anterior` e `rodovia_anterior`; `jazida.km_ref_anterior` e `rodovia_anterior`; `km_inicial_anterior` e `km_final_anterior` em `obra_faixa`, `trecho_homogeneo_faixa`, `lote_faixa` e `trecho`; `estoque_pilha.km_anterior` e `ficha_en_saio.estaca_km_anterior`. Cada uma tem o tipo e a precisão da coluna de km da própria tabela (numérico com a mesma escala; texto nas duas últimas, porque `estoque_pilha.km` e `ficha_en_saio.estaca_km` são texto). Nenhuma view lista essas tabelas por `select *` e o gatilho de auditoria usa `to_jsonb(new)`, então as colunas novas entram sem mudar nada.
- **Histórico**: `eixo_historico` (versão encerrada do eixo em uso: código, rodovia, UF, tipo, geometria, vigência, `encerrado_em` e `motivo`) e `malha_marco_historico` (marcos dessa versão, com `atributos` e `extras`; apaga junto com o eixo histórico). `eixo_id` e `marco_id` não têm chave estrangeira: a linha de origem pode sumir e o histórico fica. `authenticated` só lê, com a regra de `eixo` (mesmo cliente e concessão do usuário); não há policy nem permissão de escrita (uma migration futura grava por função `security definer`) e `anon` não tem nada. As três travas `leitor_sem_escrita_*` existem só para cumprir a guarda da suíte.
- **`sondagem_km_por_ponto`**: mesma assinatura, colunas, volatilidade e resultado; a busca de marcos ganhou o filtro `ST_DWithin(m.geom, p_ponto, 1500.0 / 90000.0)` (graus, usa `ix_malha_marco_geom`) além do filtro em geografia de 1 200 m. A caixa de graus contém o círculo de 1 200 m nestas latitudes. Antes, só o filtro em geografia lia todos os marcos da concessão (cerca de 75 ms por chamada com 25 mil marcos).
- **`eixo_proposta_km_por_ponto(p_projeto, p_ponto)`** devolve `rodovia`, `uf`, `km` e `afastamento_m`: pega o marco proposto mais próximo (qualquer rodovia da concessão, pelo índice), olha o trecho até o marco anterior e até o próximo (no mesmo eixo proposto), fica com o mais perto do ponto e interpola o km (3 casas; afastamento em metros com 1 casa). Sem vizinho, devolve o km e a distância do próprio marco. Não corta por distância (quem chama decide); sem marcos propostos, não devolve linha.
- **`eixo_converter_km(p_projeto, p_rodovia, p_km)`** converte o km em uso no km proposto: acha o lugar por interpolação entre os dois marcos de `malha_marco` que cercam o km (km igual ao de um marco usa o marco) e chama `eixo_proposta_km_por_ponto` com esse lugar. Sem linha se o km está fora dos marcos ou se os marcos vizinhos distam mais de 0,2 km. `malha_ponto` não foi reaproveitada: ela devolve o marco mais próximo em 0,1 km, sem interpolar.
- As duas funções novas são `security invoker`, `stable`, com `search_path` em `public` e `extensions`, e só `authenticated` executa.
- Casos C1081 a C1089 na suíte de acesso.

## Cadastro rodoviário: virada do eixo (`0212`)

Sem efeito visível: nenhuma tela chama as funções novas. Só o administrador do cliente executa a virada, e ela vale uma vez por concessão.

- **Tabelas** `eixo_virada` (uma linha por virada: autor, data e resumo em JSON) e `eixo_virada_revisao` (lista de revisão: registro, ponta, rodovia e km antes e depois, afastamento em metros e motivo). Leitura por cliente e concessão; ninguém grava pela API (só a função); trava de leitor nas três operações.
- **`eixo_virar(p_projeto, p_gravar default false)`** (`security definer`, `search_path` em `public` e `extensions`, só `authenticated`): exige administrador do cliente dono da concessão e uma proposta carregada; recusa se já houve virada. Com `p_gravar` falso, faz todo o trabalho e desfaz, devolvendo o resumo (ensaio). Passos: guarda eixo e marcos antigos no histórico; converte o km dos registros pelo lugar (sondagem pela coordenada; pontas de faixa pelo lugar nos marcos antigos; texto só quando é número; jazida intacta; começo sempre menor que o fim); aplica as regras de borda (mesma rodovia, corte na divisa, além do último marco vai ao fim do eixo novo, mais de 30 m do traçado e registro sem rodovia ficam listados); troca os marcos com herança de `atributos` e `extras` do marco antigo mais perto e `km_snv` interpolado; encerra os eixos antigos e cria os novos com o código da proposta; refaz `eixo_snv`. Não carrega `eixo_perfil`.
- **`eixo_virada_vigente(p_projeto)`**: devolve a virada dos últimos 30 dias, se houver (`security invoker`).
- **`cadastro_gerar_eixos_principais`** passa a achar o eixo aberto pela rodovia e UF (código `<rodovia><UF>-PS`), para não duplicar eixo depois da virada. Funções internas `eixo_virada_executar` e `cadastro_gerar_snv_eixo` sem acesso para nenhum papel.
- **Só o eixo principal substituído é encerrado**: eixo em uso de tipo `PS` cuja rodovia e UF estão nos marcos em uso ou na proposta. Eixo de outro tipo continua aberto e fora do histórico. Fim de faixa além dos marcos em uso vai ao extremo do eixo novo mais perto do lugar (o sentido do km pode ter se invertido).
- **`fn_perfil_recarregar` e `fn_malha_marco_recalcular_topografia`** (mesmo corpo da `0206` e da `0207`) passam a recarregar só eixos em uso (`vig_fim is null`): depois da virada o eixo encerrado fica com o perfil que tinha.
- Casos C1090 a C1106 na suíte de acesso.

## Superfície topográfica inteira, fatia 1 (`0215`)

Sem efeito visível. Só cria tabelas, travas, acesso e funções de registro e de gravação dos blocos medidos. Exige `postgis_raster` (a migration faz `create extension if not exists postgis_raster with schema public`; o shim cria local e no CI, com o mesmo dono do PostGIS).

- **Tabelas.** `superficie` (tipo `primitivo`, `projeto` ou `executado`; `srid` de destino SIRGAS 2000 UTM; `datum_vertical`; `versao`; `estado` `em_carga` ou `publicada`; anulação com motivo; um só primitivo vigente por concessão), `superficie_arquivo` (hashes, chave do objeto calculada pelo banco, `origem_srid` e `destino_srid`, `dt_levantamento`, `fase` `blocos`, `ladrilhos` ou `completo`, contadores de retomada), `superficie_bloco` (formato SBL1 versão 1, big-endian, 440 bytes de cabeçalho e 12 por ponto, quadrado de 100 m, até 250 000 pontos por parte, `dados` com armazenamento `external`) e `superficie_ladrilho` (raster de 128 x 128 células de 1 m; sem função de gravação nesta fatia).
- **Trava.** `trg_superficie_bloco_trava`, `trg_superficie_trava` e `trg_superficie_arquivo_trava` (`23514`). O bloco nunca muda nem se apaga; a superfície só passa de em carga para publicada e só ganha a anulação; o arquivo só avança de fase (volta só de completo para ladrilhos) e os contadores só sobem. Apagar só vale quando o pai já não existe (cascata).
- **Acesso.** Só leitura por RLS; `dados` e `rast` sem privilégio de leitura para `authenticated`. Só o arquivo `completo` aparece para quem lê, em arquivo, bloco, ladrilho e `superficie_resumo`; o administrador do cliente vê também a lista de arquivos em carga e, desde a `0222`, a superfície anulada e os arquivos dela (blocos e ladrilhos de anulada seguem escondidos).
- **Funções** (`security definer`, `search_path` fixo, sem `execute` para `public` e `anon`, com auditoria): `superficie_registrar`, `superficie_publicar`, `superficie_anular`, `superficie_arquivo_registrar`, `superficie_blocos_gravar`, `superficie_arquivo_concluir` (só administrador do cliente) e `superficie_resumo` (leitura). Internas, sem `execute`: `fn_superficie_contexto`, `fn_superficie_i4`, `fn_superficie_validar_bloco`.
- **Regras do dono.** Fuso de origem diferente do da superfície não recusa o arquivo (a conversão fica registrada); datum vertical diferente (sem diferença de caixa nem de espaços) recusa com `23514`. Medidas repetidas no mesmo lugar ficam todas (nada é fundido); a leitura (`0218`, abaixo) escolhe a medida mais próxima do ponto pedido, e a data do levantamento só desempata distância exatamente igual.
- **Eventos em `auditoria`** (`depois ->> 'evento'`): `superficie_registrada`, `superficie_arquivo_registrado`, `superficie_arquivo_concluido`, `superficie_publicada`, `superficie_anulada` (depois: `superficie_arquivo_descartado`, `0219`, e `superficie_arquivo_objeto_conferido`, `0221`).
- Desfazer: apagar as quatro tabelas e as dez funções (a `0216` troca duas dessas funções e a `0218` acrescenta duas: veja as seções abaixo). Casos C1161 a C1192 na suíte de acesso (o C1193 é o do codec do bloco).

## Superfície topográfica: teto de pontos e quem envia o lote (`0216`)

Sem efeito visível. Uma tabela, duas funções novas e duas funções trocadas (`create or replace`, corpo inteiro da `0215` com o acréscimo).

- **`superficie_limite`** (uma linha por cliente): `max_pontos_arquivo` e `max_pontos_cliente`, com `atualizado_por` e `atualizado_em`. RLS: membros do cliente e administrador da plataforma leem, sem a coluna `atualizado_por`; ninguém do aplicativo escreve direto. Sem linha para o cliente, valem 5 000 000 pontos por arquivo e 150 000 000 por cliente; esse padrão mora só em `fn_superficie_limite` (interna, sem `execute`).
- **`superficie_limite_definir(p_tenant uuid, p_max_pontos_arquivo bigint, p_max_pontos_cliente bigint)`**: só o administrador da plataforma (42501 para os demais, inclusive o administrador do cliente). Recusa com 22023 valor nulo, zero ou negativo, teto por cliente menor que o por arquivo e cliente que não existe. Cria ou atualiza a linha e grava em `auditoria` o evento `superficie_limite_definido` com os valores antigos (nulo se não havia linha) e os novos.
- **`superficie_arquivo_registrar`** (troca): recusa com 23514 o arquivo com mais pontos que o teto por arquivo e o que faria a soma do cliente passar do teto por cliente. A soma é a dos `pontos_esperados` de todos os arquivos do cliente, em qualquer fase, de todas as concessões, **inclusive os de superfície anulada**. O arquivo já registrado volta como `retomada` ou `ja_completo` antes de qualquer conferência de teto, então não conta duas vezes e baixar o teto não impede retomar. A recusa por teto do cliente não mostra o total já guardado. Toma a trava do cliente antes da trava da superfície, sempre nessa ordem.
- **`superficie_blocos_gravar`** (troca): só quem abriu o arquivo (`criado_por`) envia os lotes dele; outro administrador do mesmo cliente recebe a recusa 42501 de "arquivo que não existe".
- Desfazer: apagar a tabela e as duas funções novas e recolocar o corpo das duas funções trocadas pelo da `0215`. Casos C1194 a C1209 na suíte de acesso.

## Raster fechado para quem não entrou (`0217`)

Sem efeito visível.

- **Funções do raster fechadas para quem não entrou (`0217`).** As funções, procedimentos e agregados da extensão `postgis_raster` (493 na imagem `postgis/postgis:17-3.5`) nascem executáveis por PUBLIC. A `0217` revoga `execute` de PUBLIC e `anon` e concede a `authenticated`, achando os objetos pela dependência de extensão (não por nome). O núcleo do PostGIS não muda (mapa e perfil dependem dele). Vale para servidor próprio, local e CI: superusuário ou membro do dono das funções fecha e, se algo ficar aberto, a migration para com erro 42501. **Em banco hospedado cujo fornecedor é o dono das funções da extensão, elas NÃO ficam fechadas**: a migration só emite um aviso (`WARNING: 0217: NÃO foi possível fechar...`) e a sequência de migrations segue; só o fornecedor pode fechá-las. Nesse caso o que protege é que o serviço de dados recusa pedido sem token e que o papel de visitante precisa de acesso ao schema `public`. Para conferir: `select count(*) from pg_proc p join pg_depend d on d.objid = p.oid and d.classid = 'pg_proc'::regclass and d.deptype = 'e' join pg_extension e on e.oid = d.refobjid and e.extname = 'postgis_raster' where has_function_privilege('anon', p.oid, 'execute')` deve dar 0. Depois de `alter extension postgis_raster update`, rode `db/migrations/0217_raster_fechar_anon.sql` de novo com `psql` (é idempotente). Casos C1210 a C1214 na suíte de acesso. O teste `db/tests/raster_0217_test.sh` cobre os dois comportamentos (papel comum: avisa e `anon` segue executando; superusuário: fecha tudo) em banco descartável, e a verificação do GitHub o roda; rode-o também ao mexer na `0217` ou ao trocar a versão do PostGIS (modo de uso no cabeçalho do arquivo). O comentário do cabeçalho da `0217` diz que as funções de superfície são `security invoker`; isso não confere: elas são `security definer` e rodam como o dono do banco, e o `grant` a `authenticated` fica por decisão do dono.

## Superfície topográfica: leitura da cota no ponto e da seção no km (`0218`)

Sem efeito visível (nenhuma tela chama as funções ainda). Duas funções, sem tabela nova e sem índice novo. Ambas são `security definer` com `search_path` fixo e `set jit to off`; `anon` não executa e `authenticated` executa. Quem lê é decidido por `fn_superficie_contexto` (a mesma regra da leitura de `superficie`): outro cliente, concessão fora do alcance, superfície anulada ou em carga (para quem não é administrador) e superfície que não existe dão o mesmo 42501 e o mesmo texto.

- **`superficie_cota_no_ponto(p_superficie uuid, p_norte numeric, p_leste numeric, p_raio_m numeric default 5)`**: uma linha com `achou`, `cota_m`, `norte_m`, `leste_m`, `distancia_m`, `n_no_lugar`, `cota_min_m`, `cota_max_m`, `arquivo_id`, `datum_vertical`, `dt_levantamento` e `versao`. Raio de 0 a 5 m (22023 fora disso); coordenada fora da faixa do fuso da superfície também dá 22023 (leste de 100 000 a 900 000; norte de 6 000 000 a 10 000 000 no sul e de 0 a 1 200 000 no norte). **Vale a medida mais próxima do ponto pedido; a data do levantamento só desempata distância exatamente igual** (sem data perde; depois o arquivo criado depois; depois a posição). Nada é calculado: sem média nem interpolação.
- **`superficie_secao_no_km(p_superficie uuid, p_eixo uuid, p_trecho_snv text, p_km_snv numeric, p_esquerda_m numeric, p_direita_m numeric, p_faixa_m numeric default 1)`**: as medidas numa faixa de `p_faixa_m` (0,1 a 5 m) para cada lado da perpendicular ao eixo no km, com a distância ao eixo (negativa à esquerda), o afastamento, a cota, o norte, o leste e o arquivo. Esquerda e direita de 0 a 500 m (nulos valem 500). Só o eixo principal (PS, PC ou PD; outro tipo dá 23514) e da concessão da superfície (outro cliente: 42501). Eixo sem ponto no km: 22023. **A seção devolve todas as medidas da faixa; ela não escolhe uma por lugar.** Dois tetos, ambos com o SQLSTATE 54000 e a mesma mensagem ("A seção passa de 50000 pontos. Estreite a faixa."): 50 000 pontos na saída e 400 000 pontos de trabalho (pontos das células candidatas, somados pelo índice do bloco antes de ler qualquer ponto). A mensagem não diz qual dos dois estourou.
- Só arquivo com `fase = 'completo'` e da mesma superfície do bloco é lido. Com o comando de carga desta versão, nenhum arquivo chega a `completo` (falta o relevo de 1 m): até lá as duas funções não devolvem dado de carga real (`achou = false`; zero linhas na seção).
- Desfazer: `drop function public.superficie_cota_no_ponto(uuid, numeric, numeric, numeric); drop function public.superficie_secao_no_km(uuid, uuid, text, numeric, numeric, numeric, numeric);`. Casos C1220 a C1239 na suíte de acesso.

## Superfície topográfica: descarte de arquivo com carga parada (`0219`)

Sem efeito visível. Uma função nova e duas travas trocadas (`create or replace`); nenhum dado é gravado ao aplicar. Exige aplicar no banco.

- **`superficie_arquivo_descartar(p_arquivo, p_justificativa)`** (`security definer`, `search_path` fixo, `anon` sem `execute`): o administrador do cliente dono da superfície descarta um arquivo cuja carga parou e nunca foi concluída. Apaga os blocos do arquivo e a linha do arquivo (assim os pontos saem do banco e do teto da `0216`, e o mesmo hash pode ser registrado de novo), grava `superficie_arquivo_descartado` em `auditoria` (com justificativa, `sha256_original`, `sha256_comprimido`, quem abriu o arquivo e quando, chave do objeto, pontos e blocos já gravados e o que foi removido) e devolve `{arquivo_id, superficie_id, fase, pontos_esperados, blocos_removidos, pontos_removidos}`. Recusas: 42501 (não é administrador do cliente, ou arquivo que não existe ou de outro cliente, com o texto "Superfície fora do seu cliente ou da sua concessão."), 22023 e 22001 (justificativa de 5 a 500), 23514 (arquivo `completo`; ou com `concluido_em`, `ladrilhos_gravados` maior que zero ou algum ladrilho). O esquema não guarda "já foi completo alguma vez" e a `0215` permite a volta de `completo` para `ladrilhos`; por isso, na dúvida, qualquer indício de conclusão recusa. Superfície anulada não impede.
- **Travas.** `fn_superficie_bloco_trava` e `fn_superficie_arquivo_trava` ganham uma exceção no DELETE: vale só com a marca de transação `estrata.superficie_descarte` igual ao id do arquivo e o arquivo sem fase `completo` e sem `concluido_em`. A função liga a marca antes de apagar e a deixa vazia depois. Sem a marca (ou com a de outro arquivo), apagar bloco ou arquivo, alterar bloco e esvaziar a tabela seguem dando 23514; nada de `session_replication_role` nem `disable trigger`.
- **Dono do banco.** O dono do banco, em sessão direta, pode apagar um arquivo não concluído ligando a marca à mão, sem linha de auditoria; arquivo `completo` continua travado mesmo assim. Usuário logado (`authenticated`) que ligue a marca não apaga nada (42501).
- **Concorrência.** Toma primeiro a trava do cliente (`superficie-teto:`) e depois a da superfície, a mesma ordem do registro de arquivo.
- **Limite.** O objeto do arquivo no armazenamento não é apagado (o banco não o alcança); a chave fica na auditoria.
- Desfazer: `drop function public.superficie_arquivo_descartar(uuid, text)` e recolocar o corpo das duas travas pelo da `0215`. Casos C1240 a C1258 na suíte de acesso.

## Superfície topográfica: freio no descarte e teto de trabalho da cota (`0220`)

Sem efeito visível. Duas funções trocadas (`create or replace`, mesma assinatura); nenhuma tabela, coluna ou índice novo; nenhum dado é gravado ao aplicar. Reaplicável. Exige aplicar no banco.

- **`superficie_arquivo_descartar`: freio de 15 minutos.** Quem NÃO abriu o arquivo (`auth.uid()` diferente de `criado_por`) só o descarta 15 minutos depois do último lote enviado; quem abriu descarta quando quiser. Recusa com 23514 e a mensagem "O arquivo ... tem envio recente (último lote em ...): só quem o abriu o descarta antes de 15 minutos de parada. Outro administrador pode descartá-lo a partir de ...". A conferência vem depois das recusas de arquivo completo e de sinal de conclusão e antes de ligar a marca do descarte: recusa não apaga nem audita nada.
- **Qual carimbo.** Sem coluna nova: o arquivo só tem `criado_em` e `concluido_em`, mas cada lote gravado cria blocos com `criado_em` (e bloco nunca muda). O último envio é `greatest(arquivo.criado_em, max(bloco.criado_em))`; arquivo sem bloco conta a partir do registro. Lote reenviado que só repete blocos já gravados não cria linha e não conta como envio novo.
- **`superficie_cota_no_ponto`: teto de trabalho.** Soma, pelo índice do bloco (sem decodificar ponto), os pontos das células que tocam o raio mais 1 cm; acima de 400 000 recusa com 54000 "A cota no ponto passa de 400000 pontos de trabalho. Reduza o raio.", o mesmo teto e SQLSTATE da seção. Abaixo do teto, resultado e ordenação iguais aos da `0218` (o mais próximo; data só no empate exato). `set jit to off`, `security definer`, `search_path` fixo e grants repetidos.
- **Não entra aqui:** conferência do original no armazenamento ao concluir o arquivo (veio na `0221`, abaixo).
- Desfazer: recolocar o corpo de `superficie_arquivo_descartar` pelo da `0219` e o de `superficie_cota_no_ponto` pelo da `0218`. Casos C1259 a C1263 na suíte de acesso (e o teste sem banco `app/scripts/__tests__/superficie-banco-ligacao.test.ts`, que confere o adaptador da carga contra as funções das migrations).

## Superfície topográfica: original conferido antes de concluir (`0221`)

Sem efeito visível. Uma coluna nova, uma função nova e uma função trocada (`create or replace`, mesma assinatura); nenhum dado é gravado ao aplicar. Reaplicável. Exige aplicar no banco.

- **Decisão do dono (2026-12-24).** O banco só conclui um arquivo depois de o comando de carga avisar que conferiu o original guardado no armazenamento. O aviso é um **lembrete que evita esquecimento e chamada direta por engano; não é prova**: o banco não alcança o armazenamento e não impede quem, de propósito, declara o que não conferiu.
- **`superficie_arquivo.objeto_conferido_em`** (`timestamptz`, nula; `add column if not exists`). Fora da lista de colunas imutáveis da trava do arquivo, para a função poder gravá-la; `authenticated` só tem `select` na tabela, então atualização direta dá 42501.
- **`superficie_arquivo_objeto_confirmar(p_arquivo uuid, p_tamanho bigint, p_sha256_comprimido text)`** (`security definer`, `search_path` fixo, sem `execute` para `public` e `anon`, `authenticated` executa). Quem pode: o mesmo do envio de lote, ou seja, administrador do cliente que abriu o arquivo (`criado_por`); arquivo que não existe, de outro cliente ou aberto por outra pessoa dá o mesmo 42501 e o mesmo texto. Compara o tamanho e o resumo sha256 do objeto comprimido (hexadecimal, sem diferença de caixa nem de espaços nas pontas) com o que a linha do arquivo guarda: diferente dá 23514 e não grava nada. Igual grava `objeto_conferido_em`. Devolve `{arquivo_id, fase, conferido_em, primeira}`.
- **Repetir.** Pode confirmar de novo (a retomada confirma outra vez): só atualiza o carimbo. A auditoria `superficie_arquivo_objeto_conferido` (com `sha256_original`, `sha256_comprimido`, `tamanho_comprimido`, `chave_s3`, `fase`) é gravada só na primeira confirmação.
- **Arquivo já `completo`.** Aceita sem mudar nada (sem carimbo e sem auditoria); a conferência de tamanho e resumo continua valendo (valor errado dá 23514).
- **`superficie_arquivo_concluir`** (troca): em **cada** etapa, depois das conferências que ela já tinha (pontos gravados na etapa de blocos para ladrilhos; ladrilhos esperados na etapa de ladrilhos para completo), recusa com 23514 se `objeto_conferido_em` for nulo ("O original do arquivo ... ainda não foi conferido no armazenamento: rode o comando de carga de novo ..."). Arquivo que já está `completo` não é afetado. Escolha: exigir nas duas etapas, e não só na que fecha o arquivo, para que nenhum caminho chegue a `ladrilhos` sem a conferência.
- **Arquivo em andamento antes da `0221`.** Fica sem carimbo: rode o comando de carga de novo para o mesmo arquivo (a retomada confirma o original e conclui). Nada a migrar.
- Desfazer: recolocar o corpo de `superficie_arquivo_concluir` pelo da `0215`, `drop function public.superficie_arquivo_objeto_confirmar(uuid, bigint, text)` e `alter table public.superficie_arquivo drop column objeto_conferido_em`. Casos C1264 a C1272 na suíte de acesso (e o teste sem banco `superficie-banco-ligacao.test.ts` e os da carga em `superficie-carga.test.ts`). Para ficar de pé, o preparo dos casos antigos que concluem arquivo (`sf_f1`, `sf_f3`, `sf_ex_f`, `dc_f1`, `dc_f3`, `dc_f4`, `dc_f5`, `dc_fa`) passou a confirmar o original antes; o C1181 (contagem de eventos de auditoria) ganhou `superficie_arquivo_objeto_conferido=2`.

## Superfície topográfica: o administrador lê a superfície anulada (`0222`)

Sem mudança de tabela, coluna, função ou escrita. Só troca três políticas de leitura (`drop policy if exists` + `create policy`). Reaplicável. Exige aplicar no banco.

- **Decisão do dono (2026-12-25).** A soma do teto de pontos do cliente (`0216`) conta os arquivos de superfície anulada. Para o administrador achar o que ocupa o teto, ele passa a ver a superfície anulada e os arquivos dela, marcados como anulada na tela. Os demais usuários continuam sem ver.
- **O que a política nova abre, exatamente.** `superficie_select`: quem é administrador do cliente (`is_tenant_admin()`, a mesma condição das funções da superfície) lê toda linha de `superficie` do próprio cliente nas concessões que alcança (`user_project_ids()`), anulada inclusive; quem não é administrador lê só a superfície publicada e não anulada, como antes. A política de `superficie_arquivo` não mudou: ela já pede `superficie_id in (select s.id from public.superficie s)`, e esse conjunto agora inclui a anulada para o administrador; ele ganha, por consequência, as linhas de arquivo da superfície anulada (todas as fases). Operador, gestor, leitor, administrador de outro cliente e `anon` não ganham nada.
- **O que continua fechado.** As políticas de `superficie_bloco` e `superficie_ladrilho` ganharam `superficie_id in (select s.id from public.superficie s where s.anulada_em is null)`: sem isso, a consequência acima abriria ao administrador os blocos e ladrilhos de arquivo completo da superfície anulada. Blocos e ladrilhos de anulada seguem invisíveis para todos. As colunas `dados` e `rast` continuam sem privilégio de leitura.
- **As funções de leitura não mudam.** `fn_superficie_contexto(p, false)` escreve `anulada_em is null` na própria consulta e não depende da política; `superficie_cota_no_ponto`, `superficie_secao_no_km` e `superficie_resumo` seguem dando 42501 para a anulada, também para o administrador. Nenhuma outra consulta do aplicativo lista superfície para uso (só a tela `/admin/superficies`; o comando de carga usa a conexão do dono do banco).
- **Escrita.** Nada muda: nenhum papel escreve direto nas quatro tabelas; as funções de escrita seguem como estavam.
- **Um caso antigo mudou.** O C1165 (o administrador vê a anulada) esperava 0 linhas e agora espera 1. Os casos novos são C1273 a C1279.
- Desfazer: recolocar as três políticas pelo texto da `0215`.

## Superfície topográfica: perfil no eixo em lote (`0223`)

Uma função nova, sem tabela, coluna ou índice novo. Exige aplicar no banco. A tela do perfil da rodovia passa a ler o terreno daqui onde existe superfície publicada.

- **`superficie_perfil_no_eixo(p_superficie uuid, p_eixo uuid, p_km_ini numeric, p_km_fim numeric, p_passo_m numeric default 20, p_raio_m numeric default 5)`**: uma linha por amostra, com `km`, `cota_m`, `norte_m`, `leste_m` e `dt_levantamento`. O km é o km da concessão (a medida M da geometria do eixo, a mesma do perfil da tela). A amostra cai a cada `p_passo_m` metros sobre o eixo; a cota é a da medida mais próxima, no máximo a `p_raio_m` metros (mesma regra de escolha e de desempate de `superficie_cota_no_ponto`). Sem medida no raio, ou com o km fora da faixa do eixo, a linha vem com `cota_m` nula: nada é interpolado nem inventado.
- **Acesso.** `security definer`, `search_path` fixo, `set jit to off`. Quem lê é decidido por `fn_superficie_contexto(p, false)` (superfície anulada ou fora do alcance recusa com 42501). O eixo precisa ser do mesmo cliente e da mesma concessão da superfície (42501) e do tipo PS, PC ou PD (23514). `anon` não executa; `authenticated` executa. Só arquivo com `fase = 'completo'` é lido.
- **Limites.** Intervalo de 0 a 30 km, passo de 5 a 1000 m, raio de 0 a 5 m; eixo sem geometria recusa com 22023. Teto de trabalho: acima de 2 000 000 pontos de células tocadas, recusa com 54000.
- **Qual superfície vale.** A função não escolhe. A tela escolhe no sistema (`superficiePrimitivaVigente`): a superfície `publicada`, `tipo = primitivo`, não anulada, da concessão; havendo mais de uma, a de `publicada_em` mais recente.
- Desfazer: `drop function public.superficie_perfil_no_eixo(uuid, uuid, numeric, numeric, numeric, numeric);`. Casos C1280 a C1286 na suíte de acesso (o C1286 prova a borda: ponto a exatamente 5,0000 m do eixo entra, e o empate de distância dá o mesmo vencedor da função de um ponto).
- **Memória.** O bloco inteiro (até ~3 MB) não circula entre as etapas da consulta: elas levam só as chaves e o índice de células (404 bytes); o vetor de cada célula lida é cortado do bloco relido pela chave primária. A paridade com `superficie_cota_no_ponto` segue em 0 divergências (C1282).
- **Como a tela usa o resultado.** Onde a leitura falha, a tela mostra o terreno antigo com o aviso "Terreno medido indisponível agora. Mostrando o terreno antigo."; onde a leitura dá certo mas nenhuma amostra do intervalo tem medida, mostra o terreno antigo com a nota "A superfície medida não cobre este intervalo.". A data do levantamento na legenda é a da superfície; sem ela, a dos arquivos só se todos os que deram cota têm a mesma data, senão "levantamento sem data".

## Cadastro rodoviário: eixo encerrado e km do SNV dos marcos (`0213`)

Sem efeito visível além da lista do Cadastro (eixo encerrado aparece marcado e no fim). A migration só cria e troca funções; nenhum dado é gravado ao aplicá-la.

- **Eixo encerrado (`vig_fim` preenchido) não aceita mais** `cadastro_carregar_perfil`, a conferência do greide (`fn_greide_conferir`, usada por `cadastro_greide_gravar` e `cadastro_greide_remover_ponto`) e o contexto da topografia (`fn_topografia_contexto`, usado por `cadastro_topografia_conferir` e `cadastro_topografia_gravar`): erro `23514` "Este eixo foi encerrado em dd/mm/aaaa...". Mesmas assinaturas e acessos; só a trava é nova.
- **`eixo_snv_corrigir(p_projeto, p_gravar default false)`** (`security definer`, só `authenticated`): exige administrador do cliente, concessão do cliente e com escrita. Corrige só `trecho_snv` e `km_snv` dos marcos dos eixos principais em uso: marco de trecho de outro eixo (o dono do trecho é o eixo com mais marcos do código) recebe o trecho do vizinho do mesmo eixo e o km do SNV extrapolado dele; marco de platô (km do SNV repetido em marcos seguidos) refaz o km pelo vizinho do mesmo trecho; o km do SNV continua além do fim do trecho (decisão do dono), portanto só a conta abaixo de zero ou sem vizinho não corrige e vai para a lista de revisão. Sem `p_gravar` (conferir) faz tudo e desfaz; com `p_gravar` regenera `eixo_snv` dos eixos tocados, recarrega o perfil deles e grava uma linha em `auditoria`. Aborta com `P0001`, sem escrever, se achar mais de 2 000 marcos. Devolve JSON: `gravado`, `alvos`, `estrangeiros`, `platos`, `mudaram_trecho`, `mudaram_km_snv`, `revisao_n`, `revisao` (lista), `partes_snv_antes`, `partes_snv_depois`, `inclinacao_por_trecho`, `ms`. Repetir não muda nada.
- **`eixo_snv_corrigir_executar`** (interna, sem `execute`) faz o trabalho; **`eixo_virar`** passa a chamá-la depois de `eixo_virada_executar` (o resumo ganha `snv_corrigido`), para as viradas futuras saírem certas. O resto de `eixo_virar` é o da `0212`.
- A função de correção é de uso único: sai do banco numa migration seguinte, depois de usada em produção. Desfazer: `drop function eixo_snv_corrigir, eixo_snv_corrigir_executar;` e recriar `eixo_virar` como na `0212`, `fn_greide_conferir` e `cadastro_carregar_perfil` como na `0206` e `fn_topografia_contexto` como na `0207`.
- **Busca de km por ponto mais rápida.** `fn_topografia_km_por_ponto` (interna) deixa de ler toda aresta cujo marco inicial está a até 1250 m do ponto e passa a olhar os 4 marcos mais próximos da rodovia e UF pelo índice de `malha_marco.geom` (ordem `<->`) e as arestas que começam neles ou no marco anterior a cada um (no máximo 8). Mesma conta, mesma assinatura e mesmo resultado. Medido num banco local com 27 000 marcos de 20 m e 3 000 pontos: 2,9 s antes, 0,28 s depois (cerca de 10 vezes), sem nenhuma diferença de km ou distância nos 3 000 pontos. A recarga do perfil e a gravação da topografia usam a mesma função e ganham o mesmo fator. O script `app/scripts/topografia-banco.ts` pede `statement_timeout` de 15 min na própria conexão, sem depender da URL.
- **Retornos (`eixo_retorno`).** Tabela nova, por concessão: `rodovia`, `km_inicial` e `km_final` (km da concessão, o de `malha_marco.km`), `limite_m` de 30 a 100 (padrão 45), `observacao`, `criado_em`, `criado_por`; chave única `(projeto_id, rodovia, km_inicial)`; cascata ao apagar o cliente ou a concessão. RLS no padrão de `eixo_virada`: o aplicativo só lê (política por cliente e concessão); nenhuma política permissiva de escrita e as três políticas de trava de leitor. A lista entra por `cadastro_retornos_gravar(p_projeto, p_trechos jsonb, p_justificativa, p_gravar default false)` (`security definer`, só administrador do cliente, concessão do cliente e com escrita): troca TODOS os retornos da concessão pela lista, valida tudo antes (23514 com a lista no `detail`), sem `p_gravar` só confere, e grava em `auditoria` o total e o hash da lista, nunca a lista. Nenhum dado entra com a migration.
- **Limite de distância ao eixo na topografia.** `fn_topografia_avaliar` (interna) ganha a coluna de saída `limite_aplicado_m`: o limite padrão (`p_limite_m`, 30 m) ou, quando o km da concessão do ponto cai dentro de um retorno da rodovia, o maior entre os dois. A frase de recusa cita o limite aplicado e, em retorno, "dentro de retorno". `cadastro_topografia_gravar` guarda esse limite em `eixo_perfil.limite_m` (a coluna já existia desde a `0207`) e o resumo ganha `em_retorno`; assim o recálculo do km, que compara a distância com `limite_m`, não marca o ponto de retorno como desatualizado. `cadastro_topografia_conferir` não muda. O recálculo não consulta `eixo_retorno` de novo: rever a lista de retornos só vale na próxima gravação da topografia.
- **Obras de arte (`obra_arte`).** Tabela nova, por concessão, rodovia e UF, no km do sistema (o de `malha_marco.km`): `tipo` (`ponte`, `viaduto` ou `passarela`), `km_inicial`, `km_final` (maior que o inicial), `nome` (opcional, até 120 caracteres), `origem` (texto de até 60 caracteres, padrão `carga`), `criado_em`, `criado_por`; única por `(projeto_id, rodovia, uf, tipo, km_inicial, km_final, nome)`; cascata ao apagar o cliente ou a concessão. RLS no padrão de `eixo_retorno`. A lista entra por `cadastro_obras_arte_gravar(p_projeto, p_obras jsonb, p_justificativa, p_gravar default false)` (mesmo molde de `cadastro_retornos_gravar`: só administrador do cliente, concessão do cliente e com escrita; troca TODAS as obras da concessão; sem `p_gravar` só confere; `auditoria` só com total e hash). Cada item: `{"rodovia", "uf", "tipo", "km_inicial", "km_final", "nome"?, "origem"?}`; a rodovia e UF precisam de eixo principal em uso na concessão (eixo só encerrado é recusado, `23514`). Nenhum dado entra com a migration. A lista de valores do tipo está em `TIPOS_OBRA_ARTE` (`app/lib/cadastro/status.ts`), com teste de paridade com o CHECK.
- **`cadastro_perfil_obras(p_eixo, p_trecho)`** (`security invoker`, `stable`): devolve `obra_id`, `nome`, `tipo`, `km_snv_ini`, `km_snv_fim` das obras da rodovia e UF do eixo que cruzam o trecho SNV, em km SNV (3 casas), cortadas nos limites do trecho (obra que cruza a troca de trecho dá uma linha em cada um). A conversão é a de `fn_topografia_km_snv`, escrita dentro da função (aquela não tem `execute` para `authenticated`). Eixo encerrado: `23514`; eixo de outro cliente: `42501`. A marca "Ponte" no perfil é calculada na leitura (`cortarTerrenoPorObras`, folga de 10 m em cada ponta só para o corte; só `ponte` e `viaduto` interrompem a linha, `passarela` só ganha a barra); nenhuma coluna é gravada nas cotas. Registro para viradas futuras: `eixo_virada_executar` não converte `obra_arte` nem `eixo_retorno` (não têm km anterior); outra concessão que virar precisará converter as duas.
- Casos C1107 a C1138 na suíte de acesso.

## Janela de pavimento: localização, tamanho, defeitos e estado por camada (`0224`)

Só colunas e restrições; nenhuma tela usa isto ainda. Exige aplicar no banco. Janela antiga não é tocada: toda coluna nova é anulável e nenhuma restrição reprova linha antiga.

- **`sondagem`** ganha `pav_pista` (via: principal, marginal ou alça de acesso; mesma lista de `trecho.pista`, `TRECHO_PISTAS` em `app/lib/trecho/status.ts`), `pav_tipo_pista` (simples ou dupla; mesma lista de `segmento.tipo_pista`), `pav_faixa` (faixa 1, 2, 3 ou acostamento; a faixa 1 é a mais perto do eixo; sem "central"), `pav_sentido` (crescente ou decrescente; sempre informado na conferência, nunca deduzido do lado), `janela_comprimento_cm` e `janela_largura_cm` (cm inteiros, de 1 a 1000) e `janela_defeitos` (lista única de defeitos e patologia: os 21 códigos da DNIT 005/2003-TER mais `sem_defeito`, que não combina com outro; a lista está **a conferir contra o PDF da norma antes de publicar**). Rodovia, km, lado (LD/LE; vale para o acostamento) e a coordenada UTM (`utm_e`, `utm_n`, `utm_fuso`, `datum`) já existiam e são reaproveitados.
- **`sondagem_camada`** ganha `material_pavimento_cod` (lista fixa de 9 códigos; `outro` guarda o texto livre em `material_pavimento`, que já existia, e pede `tipo_camada_outro`: asfáltica, granular, cimentada ou solo), `estados_pavimento` (vários; `sem_alteracao_visivel` é exclusivo; `outro` pede `estado_outro_texto`), `estados_visuais` (os três estados que o técnico pode marcar a olho: contaminada por finos, mal compactada e desagregada; precisam estar também em `estados_pavimento`) e `sufixo` (letra da peça, `^[A-Z]$`, única por sondagem; preenchida pela `0225`). "Confirmado" é calculado na leitura (há ensaio da camada), não gravado. `descricao` continua obrigatória.
- **Restrições.** Cada lista é um `CHECK` de uma linha, lido pelo teste de paridade (`app/lib/__tests__/janela_pavimento_paridade_sql.test.ts`): `sondagem_pav_pista_check`, `_pav_tipo_pista_check`, `_pav_faixa_check`, `_pav_sentido_check`, `sondagem_janela_defeitos_check`, `sondagem_camada_funcao_pavimento_check`, `_material_cod_check`, `_tipo_outro_check`, `_estados_check`, `_estados_visuais_check`, `_sufixo_check`. Auxiliares com nome próprio: defeitos sem repetição e `sem_defeito` exclusivo, dimensões positivas, dado da janela só em tipo `pavimento`, local `pav_*` só em `pavimento` ou `testemunho`, e as de "outro" e de estados da camada. Que estado vale para qual camada fica no TypeScript (`app/lib/domain/sondagem/janela_pavimento.ts`); o banco confere a lista, não a combinação.
- **Trava de conferência** (`fn_sondagem_pav_conferida`, gatilho `trg_sondagem_pav_conferida`): só ao passar para `conferida` (ou trocar o tipo já conferido), um furo `pavimento` ou `testemunho` precisa de rodovia, km, via, tipo de pista, faixa e sentido (e lado LD/LE se for acostamento); a janela também de comprimento, largura e ao menos um item em defeitos. Falta algo: 23514 "Para conferir faltam: ...". Editar janela já conferida não dispara a trava, e janela antiga conferida continua como está (só precisa dos dados novos se for conferida de novo).
- **Código TypeScript.** `app/lib/domain/sondagem/janela_pavimento.ts` (listas, nomes, estados por camada, espessura total), `janela_estrutura.ts` (estrutura do pavimento por km, função pura sem SQL) e o esquema em `app/lib/sondagem/schema.ts`. Trocar o tipo de um furo com dado de janela ou de testemunho é barrado em `app/lib/sondagem/troca_tipo.ts` (`mensagemTrocaInvestigacao`), chamado por `updateSondagem`.
- Desfazer: soltar as restrições e as colunas novas, a função e o gatilho; nenhum dado antigo depende delas.

## Testemunho: extração, código e remessa (`0225`)

Só o banco; nenhuma tela usa isto ainda, e a etiqueta com QR não entra. Exige aplicar no banco.

- **Novo tipo de sondagem `testemunho`** (lista `sondagem_tipo_check`) e dois tipos novos de anexo, `foto_pista_testemunho` e `foto_tapamento` (`sondagem_anexo_tipo_check`; no TypeScript, `TIPOS_ANEXO_BANCO`; `TIPOS_ANEXO`, o que o painel oferece hoje, não mudou). As camadas do testemunho são as `sondagem_camada` (com os campos da `0224`). O resultado de ensaio não é copiado: o vínculo continua em `ensaio` com `ref_tipo = 'sondagem_camada'`.
- **Código CPA-0001.** O prefixo `CPA` é da peça extraída da pista; o corpo de prova de concreto moldado na obra terá prefixo próprio (`CPC`). Código `CP-NNNN` gravado ou reservado antes da mudança de prefixo continua válido e não é renomeado; só o código novo sai `CPA`. Um contador por concessão (`testemunho_contador`, fechada à API: RLS ligada, sem política e sem privilégio), que não reutiliza número já gravado. O gatilho `trg_sondagem_testemunho_codigo` gera o código em todo testemunho novo (ignora o que vier), recusa mudar o código depois e confere que o cliente da sessão é o da concessão (42501). O número sai de `insert ... on conflict do update`, que trava a linha: duas gravações ao mesmo tempo na mesma concessão nunca recebem o mesmo número, e transação desfeita devolve o número. Se o número já é o código ativo de outra sondagem da concessão (índice `ux_sondagem_codigo_ativo`), o gatilho avança até um livre e grava no contador o número usado. Prova com conexões reais: `db/tests/testemunho_contador_concorrencia_test.sh` (N inserções simultâneas dão CPA-0001 a CPA-000N). Cada camada ganha uma letra (CPA-0001-A) em `sondagem_camada.sufixo`, pela ordem de inserção; depois de gravada, a letra não muda (`trg_sondagem_camada_sufixo_imutavel`, 23514). A aplicação grava as camadas no lugar (atualiza as que existem, insere as novas, apaga só as que saíram do formulário); camada que já está numa remessa não é removida ("Esta camada já está em um envio ao laboratório e não pode ser removida."). Limite conhecido: a letra de uma camada apagada pode voltar a uma camada nova (usa-se a maior letra que sobrou), e a letra só fica presa depois de a peça sair em remessa (chave estrangeira).
- **Extração e tapamento** (`testemunho_dado`, uma linha por testemunho): data da camada, carga ou nota fiscal e traço (opcionais), quando e quem extraiu, quando e quem tapou e o material de recomposição (data e material andam juntos). Marcar `extraido_em` exige ao menos um anexo `foto_pista_testemunho` (rascunho sem foto pode existir) (a regra vale também ao mover o registro para outra sondagem) e apagar a última foto de um testemunho já extraído é recusado. O testemunho pode existir sem janela.
- **Remessa ao laboratório** (`testemunho_remessa`: código, data de envio, quem levou, observação; `testemunho_remessa_item`: a peça = camada do testemunho por `(sondagem_id, sufixo)`, e a caixa). Cada peça sai em uma remessa só e depois de extraída.
- **Não entra: o recebimento no laboratório.** Exigia um papel de laboratório, que a `0226` cria (seção abaixo); as colunas do recebimento continuam para tarefa futura. Campos previstos: data e quem recebeu, conferência das peças, estado de entrada (íntegro, trincado ou desagregado), diâmetro da broca e altura prévia.
- **Acesso.** Membro da concessão lê, grava e atualiza; apagar é do administrador do cliente; leitor não escreve (`testemunho_contador` entra em `leitor_sem_escrita_excecoes()`). Casos C1287 a C1307 na suíte de acesso.
- Desfazer: soltar as tabelas, funções e gatilhos novos e recolocar as duas listas de tipo como em `0001_base`.

## Envio de testemunhos ao laboratório (`0244`)

No banco o envio é a `testemunho_remessa` da `0225`; nas telas o nome é "envio". Exige aplicar no banco antes do aplicativo novo.

- **Despachar.** `testemunho_remessa_despachar(concessão, laboratório, data, quem leva, observação, peças)` grava tudo numa transação e devolve o envio. O número da guia (G-0001) é automático por concessão e não é reutilizado. O laboratório é obrigatório, ativo e do mesmo cliente (23503). Cada testemunho vai inteiro: uma linha de item por camada. Limites: 1 a 200 testemunhos, caixas de 1 a 50, data não futura. Testemunho que já está em outro envio dá 23505.
- **Retirar e cancelar.** `testemunho_remessa_retirar(envio, testemunho, motivo)` e `testemunho_remessa_cancelar(envio, motivo)`, com motivo de 1 a 500 caracteres. O testemunho volta a ficar disponível e a saída fica em `testemunho_remessa_retirada` (código, camadas, caixa, motivo, quem, quando). O último testemunho não sai por retirada: cancela-se o envio.
- **Quem pode.** Despachar: quem escreve na concessão. Retirar ou cancelar: `pode_cancelar_remessa(concessão)`, gestor ou administrador (`podeCancelarRemessa` em `app/lib/auth.ts`). Inserir e apagar direto nas tabelas foi revogado; o caminho é só pelas funções.
- **Exclusão.** Testemunho em envio não se exclui, nem pela conexão do dono do banco (23514): retire a peça ou cancele o envio antes.
- **Telas.** `/sondagens/testemunho/envios` (lista, montar, detalhe) e `/guias/testemunho?envio=<id>` (guia A4). O recebimento está na seção abaixo.

Casos C1524 a C1531 na suíte de acesso (C1304 e C1426 atualizados).

## Recebimento de testemunhos no laboratório (`0245`)

Exige aplicar no banco antes do aplicativo novo. "Peça" é o testemunho inteiro: a etiqueta e o QR são um por testemunho.

- **Laboratório do usuário.** `projeto_membership.laboratorio_id` diz qual laboratório é o da pessoa com o papel Laboratório. Só `definir_laboratorio_usuario(pessoa, concessão, laboratório)` grava, só o administrador do cliente a chama, e cada mudança vira evento na trilha. Sem laboratório, a pessoa não vê envio nenhum. **Quem já usa o papel Laboratório precisa ser ligado depois da atualização** (Administração, Usuários).
- **O que o laboratório vê.** `laboratorio_remessa_ids()` dá os envios destinados ao laboratório da pessoa. As políticas de `testemunho_remessa` e `testemunho_remessa_item` e as visões da `0226` filtram por ela (antes, qualquer envio da concessão).
- **Conferir.** `testemunho_receber(envio, testemunho, situação, por QR, observação, foto, motivo)` grava um registro em `testemunho_recebimento`. Situações: íntegra, trincada, quebrada, desagregada e não chegou. A foto é obrigatória nas três danificadas. O registro diz se a peça foi lida pelo QR ou conferida à mão. A peça que não chegou não segura as outras e pode ser recebida depois.
- **Corrigir.** Outro registro, com motivo; o anterior fica. Vale o de maior número (`vw_testemunho_recebimento_atual`).
- **Avisar o gestor.** A página inicial da obra e a lista de envios mostram as peças danificadas ou ausentes até o gestor dar ciência (`testemunho_recebimento_ciente`). Não sai e-mail.
- **Cancelar e retirar.** Envio com peça recebida não se cancela; dele só sai a peça que não chegou. Envio em que nada chegou ainda se cancela.
- **Quem pode.** Receber e corrigir: o laboratório do envio e quem escreve na concessão (`pode_receber_remessa`). Dar ciência: gestor ou administrador.
- **Telas.** `/recebimento` (lista) e `/recebimento/<id>` (conferência). O QR da guia leva o laboratório à conferência.
- **Limite.** O aplicativo envia a foto antes de gravar o registro; o banco confere o caminho do arquivo, não se ele existe.

Casos C1532 a C1537 na suíte de acesso.

## Laudo do testemunho e decisão sobre peça danificada (`0246`)

Exige aplicar no banco antes do aplicativo novo. Tudo fica numa tabela só, `testemunho_evento`: uma linha por decisão, marca ou correção, que não se altera nem se apaga.

- **Decidir sobre a peça.** `testemunho_decidir(recebimento, decisão, motivo)`, com `ensaiar` ou `nova_extracao` e motivo de 1 a 500 caracteres. Só o gestor ou o administrador (`pode_cancelar_remessa`). Vale para o registro atual do laboratório: se o laboratório corrige a conferência, a peça volta a pedir decisão. Decidir também dá ciência do aviso.
- **Camada que não será ensaiada.** `testemunho_camada_ensaiar(camada, ensaiar, motivo)`: quem escreve na concessão marca, com motivo, e desfaz. Camada com ensaio concluído não se marca. Vale a última linha de cada camada.
- **Profundidade.** Corrigir a profundidade de uma camada que já está em envio grava o valor de antes e o de depois; quem grava é o aplicativo, na mesma transação da correção. A letra não muda.
- **Laudo.** `GET /api/sondagens/<id>/laudo` gera o PDF na hora, com o que está gravado; não há versão nem cópia guardada. Só sai com a peça recebida, a decisão tomada (se chegou danificada) e, em cada camada, um ensaio com resultado ou a marca de não ensaiar. Ensaio em curso ou a repetir não conta. Se falta algo, a resposta é 409 com a lista. Quem baixa: quem vê relatórios na concessão.
- **Quem lê.** Os membros da concessão; o laboratório, só os testemunhos dos envios dele.

Casos C1538 a C1541 na suíte de acesso.

## Mistura e densidade máxima na ficha de ensaio (`0247`)

Exige aplicar no banco antes do aplicativo novo. Nenhuma ficha gravada é alterada.

- **Mistura da ficha.** `ficha_en_saio.projeto_dosagem_id` já existia e passa a ser preenchido nas fichas de mistura asfáltica (FE18, FE19, FE20, FE21, FE22, FE33 e FE34). É opcional. O gatilho `fn_ficha_traco` recusa (42501) mistura de outra concessão, na criação, na troca e quando a ficha muda de obra. O laboratório escolhe só na ficha que ele abriu, a mesma regra do lote.
- **O que o laboratório vê.** `vw_laboratorio_traco_obra`: nome, faixa, teor de projeto e situação das misturas da concessão, por obra. O cadastro da mistura continua fechado para ele.
- **Densidade máxima.** O valor da FE34 validada passa para FE19, FE20, FE22 e FE33 da mesma mistura; vale a validada mais recente. Sem a mesma mistura, a pessoa escolhe na lista das validadas da obra. A troca pede motivo. A origem fica em `atributos` (`gmm_ref_id`, `gmm_ref_motivo`, `gmm_ref_origem_id`); quem grava é o aplicativo.
- **Correção da origem.** As fichas ainda abertas recebem o valor novo e são recalculadas. As validadas não mudam: a página inicial da obra avisa quem valida.
- **Laudo.** O PDF da ficha traz o código do ensaio de origem e o dia da validação. Se a origem mudou depois, sai só o código; se o valor foi digitado no lugar de um ensaio, o laudo diz.

Casos C1542 e C1543 na suíte de acesso (C1332 e C1349 atualizados).

## Nota fiscal de ligante sem preço para o fiscal da usina (`0248`)

Exige aplicar no banco. Nenhuma linha é alterada; a migration só restringe leitura e cria uma visão. O aplicativo anterior continua funcionando depois dela.

- **Nota e PDF.** `nota_fiscal` e os anexos dela só são lidos por administrador, gestor, operador e leitor da obra (políticas restritivas `so_quem_ve_relatorios` e `anexo_nota_so_quem_ve_relatorios`, sobre `pode_ver_relatorios_obra_ids()`). Os anexos de outros assuntos não mudam.
- **Fiscal da usina.** Lê `vw_nota_fiscal_usina`: número, datas, fornecedor, toneladas e situação, sem preço, observação nem arquivo, das notas de todas as usinas que atendem as obras da concessão dele, inclusive nota de obra de outra concessão entregue na mesma usina. Operador e leitor não recebem linha da visão: leem a tabela, só nas obras deles.
- **Apontador e laboratório.** Não leem nota nem visão.
- **Telas.** As telas de notas e de usinas e a camada de ligante do mapa só abrem para quem vê relatórios. O saldo de ligante deixou de sair das notas: é o da conta da usina (`0249` a `0252`), que o fiscal acompanha.

Casos C1544 a C1547 na suíte de acesso.

## Conta de ligante da usina: pedido e chegada (`0249`)

Exige aplicar no banco antes do aplicativo novo. Nenhuma linha existente é alterada. Esta fatia só tem pedido, entrega e chegada: o saldo, o extrato e a abertura por medição vêm na `0250`. **A nota fiscal nunca soma no saldo: só a chegada confirmada soma.**

- **Conta.** `ligante_conta`: uma por usina e ligante, não por obra. Nasce no primeiro pedido e é a linha que as funções travam (`for update`). `minimo_t` nulo = sem aviso de saldo baixo.
- **Pedido.** `ligante_pedido`: obra que pediu, fornecedor, quantidade, previsão e observação. O `numero` é por cliente, começa em 1 e não salta. A obra não divide o saldo. Encerra com motivo, uma vez. A situação (pedido, a caminho, recebido em parte, recebido) é derivada, não gravada.
- **Entrega.** `ligante_entrega`: o caminhão de um pedido. `pedido_id` e `prevista_t` são obrigatórios: **caminhão sem pedido não entra**. Uma nota do cadastro só liga a uma entrega viva (índice único). Cancelar só vale sem chegada válida.
- **Chegada.** `ligante_recebimento`: peso da balança, número da nota, tanque e hora. Só acrescenta; vale o de maior `numero` da entrega. Corrigir ou anular grava registro novo com motivo (anular grava peso 0). Nem o dono do banco altera ou apaga.
- **Medição.** `ligante_medicao`: só a tabela, com a decisão do gestor (`ajustar` ou `manter`) e a anulação, cada uma gravada uma vez. As funções que a usam vêm na `0250`.
- **Quem lê.** `ligante_conta_ids()`: administrador do cliente, quem vê relatórios de obra ligada à usina (gestor, operador, leitor) e o fiscal da usina. Apontador e laboratório leem zero linhas. As cinco tabelas têm só `select` para `authenticated`; toda escrita passa pelas funções.
- **Quem pode.** `pode_receber_ligante(usina)`: administrador, gestor, operador e fiscal da usina. `pode_gerir_ligante(usina)`: a regra de `pode_reabrir_lote` (administrador ou gestor).

| Função | Quem | O que faz |
|---|---|---|
| `ligante_pedido_criar(usina, ligante, obra, fornecedor, t, previsto, obs)` | gestor da obra ligada à usina, ou administrador | Cria a conta se faltar e o pedido; devolve o pedido |
| `ligante_pedido_encerrar(pedido, motivo)` | gestor | Recusa se há caminhão a caminho |
| `ligante_entrega_despachar(pedido, t)` | gestor ou operador | Marca "a caminho" num pedido aberto; devolve a entrega |
| `ligante_entrega_cancelar(entrega, motivo)` | gestor | Só sem chegada válida |
| `ligante_receber(entrega, peso, nota_numero, nota_id, tanque, chegou_em)` | operador, fiscal, gestor | Primeira confirmação; devolve o registro |
| `ligante_receber_do_pedido(pedido, peso, nota_numero, nota_id, tanque, chegou_em)` | operador, fiscal, gestor | Pedido aberto sem caminhão a caminho: cria a entrega e confirma na mesma transação; devolve a entrega |
| `ligante_recebimento_corrigir(entrega, peso, nota_numero, nota_id, tanque, chegou_em, anular, motivo)` | gestor | Registro novo com motivo; os dados formam o registro inteiro |
| `ligante_conta_minimo(conta, t)` | gestor | Mínimo da conta; nulo desliga o aviso |

- **Conferências.** Tanque ativo, da mesma usina e do mesmo ligante da conta (23503). Nota do cadastro da mesma usina e do mesmo ligante, e do mesmo fornecedor quando ela tem um (23503); número digitado igual ao da nota (23514). Mesmo fornecedor e mesmo número na mesma usina, nos dois ligantes, só uma chegada confirmada (23505); `fn_ligante_nota_chave` compara sem olhar maiúscula, espaço, ponto, letras na frente nem zero à esquerda. O tanque já gravado numa chegada fica na correção, mesmo desativado. O número da nota é obrigatório. A hora da chegada não pode ser futura.
- **Trava.** Toda função trava a linha da conta; as que confirmam ou corrigem travam antes a linha da usina (`for no key update`), para a nota não repetir entre duas contas da mesma usina. A saída de carga não trava a conta.
- **SQLSTATE.** `P0002` não encontrado ou fora do alcance · `42501` sem papel · `23503` referência inválida · `23505` nota repetida ou chegada já confirmada · `23514` o resto.
- **Índice.** `saida_carga (usina_id, data_hora) where status <> 'cancelada'`, para o extrato da `0250`.

A `0275` muda a chegada: quando a entrega já tem nota ligada, a nota fica (`p_nota_id` nulo não a desliga mais) e o número e a série digitados têm de ser os da nota. Ver a seção da `0275`.

Casos C1548 a C1555 na suíte de acesso.

## Conta de ligante da usina: saldo, extrato, medição e saída direta (`0250`)

Exige aplicar no banco antes do aplicativo novo. Nenhuma linha existente é alterada. **Saldo teórico = medição que abriu a conta + chegadas confirmadas − ligante das massas (peso da carga × teor da receita) − saídas diretas ± ajustes decididos.** Não há tabela de saldo: a regra mora só em `fn_ligante_movimentos`, interna. Saldo baixo ou negativo só avisa, não bloqueia (caso C1571). O gestor vê o aviso no painel de ligantes e na página inicial, só das usinas que ele gere.

- **Abertura.** A primeira medição válida abre a conta e é só do gestor ou do administrador. O que aconteceu antes dela não conta.
- **Medição.** Um item por tanque ativo daquele ligante na usina, com volume e temperatura; o banco calcula as toneladas (`0253`). Não grava no futuro, nem antes da última medição. Sozinha, a medição não muda o saldo: quem decide a diferença é o gestor (`0251`).
- **Saída direta.** `ligante_saida_direta`: ligante que sai do tanque para a pista sem virar massa. Precisa ser depois da medição que abriu a conta. Só acrescenta; o gestor anula uma vez, com motivo.
- **Laboratório.** O consumo pelo teor medido aparece ao lado e não muda o saldo. Só vê esse número quem vê os ensaios da obra; para as outras, a linha volta `restrito`. O fiscal da usina não vê.
- **Outra concessão.** O extrato mostra o gasto de todas as obras da usina, com o nome, mesmo as que a sessão não acompanha (coluna `outra_concessao`). Por isso as leituras são `security definer` e conferem antes `ligante_conta_ids()`.
- **Receita.** Depois do primeiro lote, o ligante e o teor da receita não mudam: mudar o teor mudaria o consumo já descontado. O caminho é uma nova revisão. Receita ainda sem ligante aceita a inclusão.

| Função | Quem | O que faz |
|---|---|---|
| `ligante_contas()` | quem lê a conta | Saldo, última medição e massa que saiu com receita sem ligante |
| `ligante_extrato(conta, de, ate, limite, deslocamento)` | quem lê a conta | Movimentos com o saldo corrido, do mais novo para o mais velho |
| `ligante_consumo_obra(conta, de, ate)` | quem lê a conta | Consumo e saída direta por obra |
| `ligante_medir(conta, medido_em, tanques, total, obs)` | operador, fiscal, gestor | A primeira, só gestor |
| `ligante_saida_direta_registrar(conta, obra, t, saiu_em, obs)` | operador, fiscal, gestor | Obra atendida pela usina |
| `ligante_saida_direta_anular(saida, motivo)` | gestor | Uma vez, com motivo |
| `dosagem_teor_travado(receita)` | sessão do cliente | Verdadeiro quando a receita tem ligante e já tem lote |

SQLSTATE como na `0249`. Casos C1556 a C1565 na suíte de acesso.

## Conta de ligante da usina: decisão da diferença da medição (`0251`)

Exige aplicar no banco antes do aplicativo novo. Só duas funções; nenhuma tabela nem linha existente muda. As duas são só do gestor ou do administrador, pedem motivo e só valem para a **última** medição válida da conta.

| Função | O que faz |
|---|---|
| `ligante_medicao_decidir(medicao, decisao, diferenca, motivo)` | `ajustar` lança no extrato a diferença (medido − teórico daquela hora) e o saldo passa a contar do medido; `manter` só registra |
| `ligante_medicao_anular(medicao, motivo)` | Tira do extrato a medição e o ajuste dela |

- **Uma vez.** A decisão não se refaz: para mudar, anule a medição e registre outra. `diferenca` é a que o gestor viu na tela: se um lançamento mudou nesse meio-tempo, a decisão é recusada.
- **Medir de novo sem decidir.** A medição anterior deixa de aceitar decisão, e nada se perde: a diferença dela, que não entrou no saldo, aparece inteira na medição nova.
- **Ajuste fixo.** O ajuste guarda as toneladas da hora da decisão. Se uma chegada, um lote ou uma saída de antes dela muda depois, a diferença mostrada se refaz e o extrato avisa que os lançamentos mudaram; o ajuste fica.
- **Abertura.** A medição que abriu a conta não tem diferença a decidir. Anulada ela, sendo a única, a conta volta a ficar sem saldo até o gestor medir de novo.

SQLSTATE como na `0249`. Casos C1566 a C1570 na suíte de acesso.

## Ajuste antigo de estoque de ligante vira histórico (`0252`)

Exige aplicar no banco. Nenhuma linha é apagada nem alterada. A conta de ligante da usina (`0249` a `0251`) substitui o estoque antigo, que somava as notas e aceitava ajuste à mão por obra.

- **Só leitura.** Ninguém insere, muda ou apaga em `ligante_ajuste_estoque` pela API; quem lia continua lendo. `restaurar_versao` deixa de aceitar a tabela.
- **Nada é migrado.** Os ajustes antigos não entram na conta nova: ela começa na primeira medição do tanque.
- **Ordem.** Entre aplicar e publicar o aplicativo novo, o botão antigo de ajuste responde "acesso negado".
- **Visões antigas.** `vw_estoque_ligante_saldo` e `vw_estoque_tanque_saldo` ficam até o aplicativo que as lê sair do ar; saem em outra migration.

Casos C64 a C68 e C1572 na suíte de acesso.

## Toneladas do tanque calculadas pela temperatura (`0253`)

Exige aplicar no banco antes do aplicativo novo. Nenhuma linha existente é alterada. **Toneladas = volume × fator × densidade a 20 °C ÷ 1.000.** O ligante quente ocupa mais espaço; o fator leva o volume para 20 °C. As fontes estão em [`docs/tecnica/08-fontes-dos-calculos.md`](tecnica/08-fontes-dos-calculos.md).

- **Fator.** CAP pela Tabela II da Resolução ANP 894/2022; emulsão pela tabela pública do Mississippi, passada de 60 °F para 20 °C. Asfalto diluído não tem tabela: as toneladas continuam digitadas.
- **Densidade a 20 °C.** `ligante_recebimento.densidade_20_kgm3`, do certificado da última carga que chegou antes da medição, naquele tanque ou sem tanque informado. Se ela veio sem densidade, vale `tanque_ligante.densidade_estoque_kgm3`.
- **Sem densidade ou fora da tabela.** A medição grava com `medido_t` nulo: não muda o saldo e não recebe decisão. A que abre a conta é recusada, porque precisa das toneladas.
- **Usina sem tanque cadastrado.** No CAP e na emulsão só aceita total zero: sem volume e temperatura não há o que calcular.
- **Registro.** Cada item de `ligante_medicao.tanques` guarda fator, volume a 20 °C, densidade, origem dela, chegada usada e tabela.
- **Aplicativo anterior.** Continua funcionando: a tonelada que ele manda é ignorada. Publique o novo logo depois do banco: até lá, corrigir uma chegada apaga a densidade dela, e medição sem toneladas aparece como 0 t.

| Função | Quem | O que faz |
|---|---|---|
| `ligante_medicao_calcular(conta, medido_em, tanques)` | operador, fiscal, gestor | A mesma conta, sem gravar, para a tela mostrar antes |
| `ligante_receber`, `ligante_receber_do_pedido`, `ligante_recebimento_corrigir` | como na `0249` | Ganham `p_densidade`, opcional |

Casos C1573 a C1580 na suíte de acesso.

## Amostra que viaja da coleta ao laudo (`0254`)

Exige aplicar no banco antes do aplicativo novo. As fichas que já existem ficam com `exige_amostra = false` e são validadas como antes. **Não confundir com `amostra` (`0001`), que é da jazida, nem com o testemunho, que tem envio próprio (`0244`).**

- **Amostra.** `amostra_campo`, com código `AM-000001` por cliente. Os dados mudam só antes do envio, da chegada e da primeira ficha.
- **Envio.** `amostra_envio`, com guia `GA-0001` por concessão. A amostra está em um envio de cada vez.
- **Chegada.** `amostra_recebimento` só acrescenta; vale o registro de maior número. Fora de "em ordem", a foto é obrigatória e a amostra espera a decisão do gestor. Corrigir a chegada pede nova decisão.
- **Situação.** `vw_amostra_situacao` calcula: registrada, enviada, espera decisão, recebida, nova amostra pedida ou cancelada.
- **Trava na ficha.** O gatilho `fn_ficha_amostra` recusa validar sem amostra recebida nas fichas FE02, FE06, FE09, FE12, FE14, FE15, FE17, FE19, FE20 e FE34. A FE36 aceita amostra e não exige. Vale também para quem usa o aplicativo anterior: publique o novo logo depois do banco.
- **Depois da validação.** A chegada e a decisão não mudam mais.

| Função | Quem | O que faz |
|---|---|---|
| `amostra_registrar(obra, dados)` | gestor, operador, fiscal da usina, apontador, laboratório | Registra e gera o código. O laboratório registra só para o laboratório dele |
| `amostra_corrigir(amostra, dados)` | quem registrou ou o escritório da obra | Corrige os dados da coleta |
| `amostra_cancelar(amostra, motivo)` | gestor | Cancela, com motivo |
| `amostra_envio_despachar(...)`, `amostra_envio_cancelar(envio, motivo)` | despachar, quem registra nas obras das amostras; cancelar, só o gestor | Despacha e cancela a guia |
| `amostra_receber(...)` | laboratório de destino ou quem escreve na concessão | Registra ou corrige a chegada |
| `amostra_decidir(...)` | gestor | Ensaiar assim mesmo ou pedir nova amostra, com motivo |

Casos C1581 a C1590 na suíte de acesso.

## Ligante: série da nota e conta sem pedido (`0255`)

Exige aplicar no banco antes do aplicativo novo. O aplicativo anterior continua gravando chegada: para o banco a série é opcional, e quem a exige é a tela.

- **Série da nota.** `ligante_recebimento.nota_serie`, até 10 caracteres. Nula nas chegadas anteriores, que a tela mostra como "série não informada".
- **Nota repetida.** Mesma usina, fornecedor, número e série. Zeros à esquerda não contam: "001" é igual a "1". Se uma das duas chegadas não tem série, vale só o número.
- **Conta sem pedido.** `ligante_conta_abrir(usina, ligante)` é do gestor e do administrador, nas usinas que gerem. Se a conta já existe, devolve a que há. O saldo começa na primeira medição do tanque.

Casos C1591 a C1595 na suíte de acesso.

## Prazo de guarda das cargas (`0256`)

Exige aplicar no banco antes do aplicativo novo. O aplicativo anterior continua funcionando com este banco.

- **Prazo por cliente.** `tenant.guarda_carga_anos` (1 a 60) e `guarda_carga_desde`. Só `guarda_carga_definir(anos)` grava, e só o administrador do cliente a chama. Nulo retira o prazo. Sem prazo, nada é apagado.
- **Rotina.** `anonimizar_cargas_vencidas()` roda uma vez por dia, disparada pelo aplicativo. Apaga a posição lida pelo celular e o contato do motorista, e mascara os mesmos campos em `auditoria`. Nenhuma linha de carga ou de histórico é apagada. Devolve só contagens.
- **Espera.** A rotina só age 7 dias depois de o prazo ser definido ou mudado.
- **Marca.** `saida_carga.anonimizada_em` e `descarga_carga.anonimizada_em` dizem quando o dado foi apagado. A tela mostra a data.
- **Alarme.** `rotinas_situacao()` ganha `guarda_carga`: "parada" depois de 26 horas sem uma volta.
- **Sem volta.** O dado apagado só existe em cópia de segurança. Quem restaura uma cópia antiga recebe o dado de novo; a rotina apaga outra vez na volta seguinte.

Casos C1596 a C1601 na suíte de acesso.

## Envio do aplicativo de campo (`0257`)

Exige aplicar no banco antes do aplicativo novo. O aplicativo anterior continua funcionando com este banco.

- **Código provisório.** `sondagem.codigo_provisorio` guarda o código que o aparelho deu em campo. Não se repete entre os registros ativos da concessão.
- **Um passo só.** `fn_sync_sondagem_campo(p_sondagem, p_camadas, p_dado)` grava a sondagem, as camadas e, no testemunho, os dados de produção. Se uma parte falha, nada fica. Roda com a permissão de quem chama: a RLS decide.
- **Repetição.** O id nasce no aparelho. Enviar de novo devolve o código já gravado e não muda nada. O mesmo id com outro tipo ou outra concessão é recusado.
- **Sempre rascunho.** Cliente, autor e situação vêm da sessão, nunca do que foi enviado.
- **Etiqueta reservada.** O código reservado fica com a peça. Código que não é de reserva, ou já usado, é recusado; o banco não troca por outro.

Casos C1602 a C1604 na suíte de acesso.

## Código do celular no recebimento (`0258`)

Exige aplicar no banco antes do aplicativo novo. O aplicativo anterior continua funcionando com este banco.

- **Uma coluna a mais.** `vw_laboratorio_peca` ganha `codigo_provisorio`, o código que o aparelho deu em campo. A etiqueta impressa sem sinal leva esse código no QR, e o laboratório acha a peça por ele.
- **Mesmo acesso.** As linhas que cada pessoa vê não mudam.

Caso C1605 na suíte de acesso.

## Monitoração do pavimento: referência de km, campanhas, cargas e limites (`0267`, `0268`, `0269`)

Exige aplicar no banco antes do aplicativo novo. O aplicativo anterior continua funcionando com este banco: as telas novas não existem nele. Aplicar na ordem, primeiro a `0267`.

- **Referência de km (`0267`).** `km_referencia` guarda, por rodovia, UF e trecho SNV, o km SNV, o km PER (o da concessão) e o traçado em 2D. É cópia própria de `eixo_snv`, para a conversão não depender do eixo vigente. Só se lê; quem grava é `km_referencia_copiar(eixo, rodovia, uf, fonte)`, que só o administrador do cliente executa e que troca todos os trechos daquela rodovia e UF na concessão. A rodovia é gravada em maiúsculas, sem espaço nas pontas e com os espaços repetidos reduzidos a um, e a conversão compara os dois lados do mesmo jeito. Hoje nenhuma tela chama essa função; quem vê "a referência de km dessa rodovia ainda não foi carregada" na importação deve pedir ao administrador da plataforma.
- **Conversão de km (`0267`).** `pavimento_converter` devolve, para cada ponto, o km SNV e o km PER de começo e de fim. Com coordenada a até 100 m do traçado, o começo vem da projeção do ponto no trecho mais próximo (`metodo = coordenada`). Sem coordenada, ou com ela mais longe, vem do km escrito na referência informada, SNV ou PER (`metodo = km_escrito`). Sem trecho que contenha o km escrito, a linha volta como `sem_correspondencia`. O fim é o começo mais a extensão escrita, no mesmo avanço físico.
- **Campanha, carga e leitura (`0268`).** `campanha_pavimento` pertence à concessão, tem nome único nela, não troca de concessão, de autor nem de data de criação (quem não é privilegiado recebe `42501`) e não se apaga depois de ter carga. `carga_pavimento` é um arquivo importado: entra inteiro ou não entra, e o mesmo arquivo (hash) não entra duas vezes enquanto a primeira carga estiver em vigor. `leitura_pavimento` é uma linha do arquivo, com a aba e a linha de origem, o km escrito, o km SNV, o km PER, o método da conversão, a coordenada, o valor e o detalhe. Ninguém de `authenticated` insere carga nem leitura direto: só `gravar_carga_pavimento`.
- **Gravar a carga.** `gravar_carga_pavimento(campanha, carga, leituras)` confere papel, formato dos campos e a referência de km, e grava tudo ou nada. A recusa traz a aba e a linha do arquivo. Rodovia e faixa são gravadas em maiúsculas e sem espaço sobrando; o km aceito vai de 0 a 9999,999. Dentro da mesma carga, segmentos que só se tocam na ponta e pontos no mesmo km (o FWD repete o ponto) passam; segmentos que se sobrepõem por escrito são recusados. Contra as outras cargas em vigor da campanha vale o km PER, com folga: o trecho comum tem de passar do menor valor entre 0,05 km e a metade da menor extensão para haver conflito (`23505`).
- **Cancelar a carga.** `cancelar_carga_pavimento(carga, motivo)` marca a carga como cancelada, com motivo de até 500 caracteres e o autor. A carga e as leituras ficam guardadas, saem dos resumos e não mudam mais. Depois de cancelada, o mesmo arquivo pode entrar de novo.
- **Limite.** `limite_pavimento` guarda o valor por parâmetro, pista e base do segmento (200 m ou 1000 m), o sentido (máximo ou mínimo), a extensão mínima em percentual, a vigência e a fonte. Papel `contratual` decide a situação; papel `alerta` só informa. Dois limites do mesmo parâmetro, pista, base e papel não têm vigência sobreposta. Só o administrador do cliente grava.
- **Situação de cada leitura.** `vw_leitura_pavimento` só traz leitura de carga em vigor. Limite máximo: acima do limite não atende; acima de 90% do limite, até o limite, está em risco; o resto atende. Limite mínimo: abaixo do limite não atende; do limite até 110% dele, inclusive, está em risco; acima disso atende. Sem arredondar antes de comparar. Valor nulo é `sem_leitura`; sem limite contratual vigente na data da medição é `sem_limite`. A extensão da leitura é a diferença entre os km PER: até 0,5 km vale a base de 200 m, acima disso a de 1000 m; leitura pontual (extensão zero) não tem base e fica sem limite. O alerta marca a leitura que passa do limite de alerta, sem mudar a situação.
- **Resumo.** `vw_campanha_pavimento_resumo` soma os km por situação em cada campanha, parâmetro, rodovia, UF, sentido, pista e faixa.
- **Acesso.** Quem vê a concessão e não é só laboratório lê as quatro tabelas, `km_referencia` e as duas visões. Escrevem em campanha, carga (pela função) e cancelamento os papéis que escrevem na concessão (`pode_escrever_projeto`: administrador da concessão, gestor e operador, além do administrador do cliente). Limite é só do administrador do cliente (`is_tenant_admin()`). Campanha, carga e limite entram na trilha `auditoria`, com a concessão preenchida, pelo gatilho `fn_auditoria_pavimento`. A leitura não entra: são milhares de linhas por carga, e a carga já guarda o arquivo, o hash e o autor.
- **Desfazer.** `0268`: apagar as visões, as funções `gravar_carga_pavimento`, `cancelar_carga_pavimento`, `pavimento_intervalo`, `fn_auditoria_pavimento` e `fn_campanha_pavimento_imutavel` e as quatro tabelas, nesta ordem: leitura, carga, limite, campanha. `0267`: apagar as duas funções e a tabela `km_referencia`.

- **Conversão com traçado grande (`0269`).** Refaz `pavimento_converter` sem mudar o resultado: o traçado de cada trecho vira geografia uma vez por chamada (CTE `ref` materializada) e a posição do ponto no traçado é calculada uma vez por ponto. Antes, o custo por ponto crescia com os vértices do traçado (14 ms com 100 mil vértices; 5.000 pontos levavam 192 s na gravação); agora são cerca de 1,5 ms por ponto. Desfazer: reaplicar a definição da `0267`.

Casos C1635 a C1654 na suíte de acesso. O roteiro de tela `e2e/casos/42-monitoracao-pavimento.spec.ts` percorre o fluxo pelas telas.

## Densidades e fresado em toneladas (`0265`, `0266`)

Exige aplicar no banco antes do aplicativo novo. Enquanto o aplicativo anterior estiver no ar com este banco, o saldo de fresado não aparece nele; registrar fresagem e transferência continua funcionando.

- **Densidade por material e estado.** `densidade_referencia` guarda a média da literatura, com a fonte, para quatro estados: natural, solto, compactado e grãos. Só migration grava nela. Valor sem fonte conferida fica com `fonte` nula. `densidade_obra` guarda o que a obra mediu, com data e método. `densidade_em_vigor` devolve a medida da obra; sem ela, a da literatura.
- **Quantidade em peso ou volume.** `fresagem_registro.medida` aceita `peso`, `volume_solto` e `volume_cortado`; `transferencia_rap.medida` aceita as duas primeiras. Registro antigo vale como volume solto. O volume cortado usa a densidade do estado natural, que é a da camada antes da fresagem.
- **Saldo em toneladas.** `vw_rap_massa` calcula a massa de cada lançamento, e as visões de saldo trocam `saldo_m3` por `saldo_t`. A massa não fica gravada: quando a obra mede a densidade, o que já foi lançado acompanha. `estimado` diz se alguma parte usa a literatura.
- **Cancelar com motivo.** `cancelar_registro` atende fresagem, transferência, pilha, jazida e densidade da obra. Cancelam o administrador, o gestor da obra e quem lançou, se escreve na obra; a jazida, só o administrador do cliente. O registro cancelado fica guardado, sai do saldo e não muda mais. Pilha com fresagem, transferência ou lote ligado é recusada.
- **Levantamento da pilha.** `vw_pilha_ultimo_levantamento` traz a massa, a densidade usada e de onde ela veio.

Casos C1626 a C1634 na suíte de acesso.

## Usina e obra (`0263`, `0264`)

Exige aplicar no banco antes do aplicativo novo. O aplicativo anterior continua funcionando, mas mostra um erro genérico nas recusas novas.

- **Só receita aprovada abre lote.** `abrir_lote` recusa as outras com `RC001`. Reabrir um lote não exige receita aprovada. `cadastros_pendentes` (`0264`) passa a avisar que falta receita aprovada.
- **Obra parada recusa lançamento novo.** O gatilho `trg_0_obra_parada`, em 19 tabelas, recusa com `OB001` quando a obra está pausada ou encerrada. `obra.parada_em` guarda o momento da parada. Editar o que existe, descarregar a carga que já saiu, concluir a ficha e tratar a não conformidade continuam possíveis.
- **Registro feito antes da parada entra com marca.** O aplicativo manda a hora do aparelho no cabeçalho `X-Registrado-Em`. Se ela for anterior à parada, o registro entra e `lancamento_atrasado` guarda a hora do registro, a da parada e a do recebimento. A hora vem do aparelho: é um indício para a conferência, não uma prova.
- **Não conformidade espera o fim do caso.** A de carga retida ou recusada só encerra depois do encerramento da retenção ou da recusa.
- **Massa do lote.** `vw_lote_massa` dá a produzida, a aplicada e a devolvida, com a permissão de quem lê. A carga retida na usina não entra na devolvida.

Casos C1619 a C1625 na suíte de acesso.

## Papel único de administrador da concessão (`0262`)

Exige aplicar no banco antes do aplicativo novo. Com este banco, o aplicativo anterior continua igual, salvo que escolher Proprietário ao convidar ou editar uma pessoa dá erro.

- **Quem era Proprietário vira Administrador da concessão.** Os dois papéis tinham as mesmas permissões em todas as ações: ninguém ganha nem perde acesso. A troca fica na trilha de auditoria.
- **O valor `owner` continua no tipo `user_role`** e nas funções antigas que o citam, porque o Postgres não remove valor de enum. A restrição `projeto_membership_sem_owner` impede que volte a ser usado.
- Desfazer: `alter table public.projeto_membership drop constraint projeto_membership_sem_owner`. Quem foi convertido continua administrador.

Caso C1618 na suíte de acesso.

## Cadastros que faltam (`0260`, `0261`)

Exige aplicar no banco antes do aplicativo novo. O aplicativo anterior não usa a função e continua igual.

`cadastros_pendentes(obra)` diz o que falta cadastrar para a pessoa da sessão trabalhar naquela obra. Ela só lê. Sem obra, vale para a pessoa do laboratório, nas concessões dela. Cada linha traz o tipo, os cadastros envolvidos, se a pessoa pode resolver e os nomes de quem resolve.

- **Só o que trava.** Entram: pessoa sem laboratório, cliente sem laboratório, obra sem laboratório, laboratório sem responsável, obra sem trecho, sem etapa, sem usina, usina sem código, concessão sem mistura ativa, cliente sem termômetro calibrado e obra sem empreiteira habilitada. Limite de aceitação não entra, porque sem ele vale o da norma.
- **Cada pessoa vê as suas.** O laboratório lê o que impede a ficha; o fiscal da usina, o que impede lote e carga. Quem só consulta não recebe nada.
- **Em ordem.** Código e termômetro só aparecem depois que a obra tem usina ligada; a mistura também.
- **Quem resolve.** Segue a regra de gravação de hoje: o administrador em todos; o gestor no que é da concessão; o operador na mistura. A `0261` corrige a usina: o gestor da obra também cadastra a primeira do cliente, e o aviso passa a dizer isso.
- Desfazer: `drop function public.cadastros_pendentes(uuid)`, depois de voltar o aplicativo.

Casos C1613 a C1617 na suíte de acesso.

## Assinatura do laudo de ensaio (`0259`)

Exige aplicar no banco antes do aplicativo novo. **Muda o que o aplicativo anterior consegue fazer:** a partir daqui, ficha sem assinatura não é validada nem reprovada, e o aplicativo anterior não tem o botão de assinar. Publique o novo logo depois do banco.

- **Responsável.** `laboratorio_responsavel` guarda quem assina pelo laboratório e a função que sai no laudo. Só o administrador do cliente marca e desmarca. Pode ser marcada a pessoa com papel Laboratório ligada àquele laboratório, ou o operador de uma obra ligada a ele. Quem perde o papel deixa de valer, sem apagar a marca.
- **Assinatura.** `ficha_assinatura` guarda nome, função, laboratório, data e hora, e o conteúdo assinado. Quem chama não informa nenhum desses dados: o banco lê da sessão e do cadastro. Uma assinatura válida por ficha.
- **Trava na decisão.** Validar e reprovar pedem assinatura válida. Devolver, repetir e descartar não pedem. Trocar validada por reprovada, ou o contrário, não pede nova assinatura.
- **Correção anula.** Mudar o conteúdo da ficha assinada anula a assinatura, que continua no histórico.
- **Fichas anteriores.** As decididas antes da `0259` ficam como estão, e o PDF diz que são de antes da assinatura eletrônica.

| Função | Quem | O que faz |
|---|---|---|
| `marcar_responsavel_laboratorio(laboratorio, usuario, funcao)`, `desmarcar_responsavel_laboratorio(laboratorio, usuario)` | administrador do cliente | Marca e desmarca o responsável |
| `laboratorio_responsaveis(laboratorio)` | quem vê o laboratório | Lista marcados e candidatos |
| `assinar_ficha(ficha, versao)` | responsável marcado, com a ficha em ensaio | Assina a versão que está na tela |
| `ficha_assinatura_situacao(ficha)` | quem vê a ficha | Diz quem assina, o que falta e quem resolve |
| `assinatura_pendencias()` | administrador | Conta, por concessão, obra sem laboratório e laboratório sem responsável |

Casos C1606 a C1612 na suíte de acesso.

## Papel Laboratório (`0226`)

Novo valor `laboratorio` em `public.user_role`, dado por vínculo de concessão como os outros papéis (tela de usuários e convite oferecem a opção sozinhos, pela lista `USER_ROLES`). Só o banco, a matriz de permissões, o menu e as funções de `app/lib/auth.ts`; **nenhuma tela de remessa ou de recebimento**. Exige aplicar no banco. Esta fatia é de banco e permissão; as telas do laboratório (remessa, recebimento, ficha) vêm depois.

**O que o papel vê e grava** (decisão do dono):

| | Laboratório |
|---|---|
| Remessas de testemunho e peças (itens) da concessão dele | lê; atualiza só as colunas do recebimento (hoje nenhuma: só o carimbo `atualizado_em`) |
| Criar, apagar remessa ou peça; mudar caixa ou observação | não (42501) |
| Da peça | só código (o definitivo e o do celular), km, sentido, faixa, camadas e fotos (`vw_laboratorio_peca`, `vw_laboratorio_peca_foto`) |
| Fichas de ensaio das obras da concessão | lê todas; cria e edita em rascunho, em coleta e em ensaio |
| Validar, reprovar, mandar repetir, descartar; reabrir ficha decidida; apagar ficha | não |
| Obra, concessão, sondagem, cadastros, mapa, tarefa, NC, ensaio, indicadores, auditoria, administração | não (leitura devolve zero linha) |
| Arquivo | abre a foto da peça e o logotipo; não envia, troca nem apaga |

**Como o acesso é limitado.** (1) `user_project_ids()` e `user_has_project()` passam a ignorar o vínculo `laboratorio`: o laboratório não é "membro" da concessão para as mais de 170 políticas que usam essas funções. (2) Toda tabela com RLS lida por `authenticated` ganha a política restritiva `laboratorio_sem_leitura` (nega leitura a quem tem **só** vínculo de laboratório), o que fecha também as tabelas que só conferem o cliente. Exceções em `laboratorio_leitura_excecoes()`: `testemunho_remessa`, `testemunho_remessa_item` e `ficha_en_saio` (políticas próprias), `tenant`, `aceite_termos`, `tenant_politica_privacidade` e as tabelas de referência sem dado de cliente; `app_user` e `projeto_membership` só mostram a própria linha. **Tabela nova com RLS precisa levar a política `laboratorio_sem_leitura` (ou entrar na lista de exceções, com motivo)**: o caso C1339 falha sem isso, como a trava de leitor (vale também para tabela com leitura só por coluna e para tabela particionada). (3) Remessa e peça: política própria de leitura e de atualização e gatilho `fn_testemunho_so_recebimento` (recusa mudar coluna fora da lista livre; dono do banco e quem escreve na concessão passam). Ficha: políticas `ficha_laboratorio_*` (status só `rascunho`, `em_coleta`, `em_ensaio`, antes e depois da gravação) e as travas `so_quem_ve_relatorios` e `leitor_sem_escrita_ins/upd` ganham a exceção do laboratório; o gatilho `fn_ficha_laboratorio_sem_decisao` recusa (42501) o laboratório gravar `validado_por`, `validado_em` e `motivo_reprovacao`. As duas visões da peça são `security_barrier`. A migration começa com `lock_timeout = '5s'` e só solta política que existe. (4) Quem acumula papel (laboratório numa concessão, operador noutra) segue com o acesso do outro papel; o vínculo de laboratório não lhe dá leitura extra, e as travas de "só laboratório" (`eh_so_laboratorio()`) não o atingem.

**Funções novas** (execute só para `authenticated`; paridade com `lib/auth.ts` em `app/lib/__tests__/auth_laboratorio.test.ts`): `pode_receber_remessa(projeto)`, `pode_preencher_ficha(obra)`, `pode_ver_fichas(obra)` (as três: a regra do escritório mais o laboratório), `laboratorio_projeto_ids()`, `laboratorio_obra_ids()`, `eh_so_laboratorio()`, `laboratorio_leitura_excecoes()`. Validar ficha não tem função nova: é `ehValidadorFicha` (administrador do cliente ou gestor da obra), e o laboratório nunca é um dos dois.

**Limites conhecidos.** (Resolvidos pela `0227`, seção abaixo: nome da obra, equipamento e lote.) Arquivo de foto servido pelo armazenamento de objetos (R2) é autorizado pelo servidor; a política em `storage.objects` vale para o armazenamento do banco.

Casos C1330 a C1341 na suíte de acesso. Desfazer: apagar as políticas `laboratorio_*`, os gatilhos, as visões e as funções novas, e recolocar `user_project_ids`/`user_has_project` e as travas da ficha como estavam (o valor do enum não se remove).

## Fichas do laboratório (`0227`)

Liga as telas de ficha ao papel `laboratorio` (DECISÃO-371). Exige aplicar no banco. Nenhuma tabela nova (a guarda C1339 não muda).

- **Sete visões `security_barrier`**, só leitura (`revoke all` de `public`, `anon` e `authenticated`; depois `select` para `authenticated` e `service_role`: nenhum insert, update, delete nem truncate), todas filtradas por `laboratorio_projeto_ids()`/`laboratorio_obra_ids()`. Identificação: `vw_laboratorio_obra` (`id`, `nome`: só o nome da obra), `vw_laboratorio_equipamento` (`id`, `codigo`, `descricao`, `ativo`, do cliente atual, sem apagados) e `vw_laboratorio_lote` (`id`, `obra_id`, `ticket`, `data_usinagem`: um lote por obra do laboratório, ligado à obra direto ou pela usina que a atende). Regras do cálculo da ficha, só da concessão dele: `vw_laboratorio_limite_aceite` (`obra_id`, `tipo`, `valores`: limite do cliente e da obra), `vw_laboratorio_fe_habilitada` (`obra_id`, `fe_code`, `habilitada`), `vw_laboratorio_projeto_dosagem` (`id`, `temperatura_alvo`) e `vw_laboratorio_projeto_dosagem_curva` (`dosagem_id`, `peneira`, `passante_pct`). O laboratório preenche a ficha com as mesmas regras do escritório (limite do cliente e da obra, valores travados do traço, ensaios habilitados da obra) sem ler as tabelas. Quem não é laboratório lê zero linha.
- **Equipamento na ficha (DECISÃO-373).** `ficha_equipamento` deixa de ser negada ao laboratório nas fichas que ele lê (a `laboratorio_sem_leitura` passou a conferir a ficha). Ligar e soltar valem só com a ficha em rascunho, em coleta ou em ensaio, de obra dele **e criada por ele** (`criado_por = auth.uid()`; na ficha de colega, 42501 ou nenhuma linha); ligar exige equipamento ativo da visão. As travas `leitor_sem_escrita_ins` e `leitor_sem_escrita_del` ganharam essa exceção; as dos outros papéis não mudam.
- **Lote na ficha.** Gatilho `trg_ficha_laboratorio_lote`: o laboratório só muda `lote_usinagem_id` na ficha que ele criou (senão 42501), e o lote tem de estar em `vw_laboratorio_lote` para a mesma obra da ficha. Valor sem mudança passa; dono do banco e quem escreve na obra não são afetados.
- **Criar, mover e descartar.** Política `ficha_laboratorio_insert`: o laboratório cria ficha em nome dele (`criado_por = auth.uid()`). `fn_ficha_laboratorio_sem_decisao` reescrita: o laboratório anda entre rascunho, em coleta e em ensaio (nos dois sentidos, em ficha própria ou de colega); só muda para `descartado` a partir de `rascunho` criado por ele (senão 42501), e nessa troca grava `motivo_reprovacao` (a justificativa) mas não muda o `parecer`. Não troca a obra (`obra_id`) nem o autor da ficha, e não grava `validado_por`, `validado_em`. A política `ficha_laboratorio_descartar` exige a ficha não apagada (`excluido_em is null`). O gatilho fecha o furo de duas políticas de update permissivas (o `using` de uma casando com o `check` da outra).
- **Fora desta fatia:** baixar ou exportar a ficha (segue 403 para o laboratório) e telas de remessa e recebimento.

Casos C1342 a C1354 na suíte de acesso (total 1217); o C1332 (varredura de tabelas que o laboratório lê) passou a listar `ficha_equipamento` e as sete visões. Desfazer: apagar as sete visões, as políticas `ficha_laboratorio_descartar` e `ficha_laboratorio_insert` e o gatilho de lote, e recolocar `laboratorio_sem_leitura` em `ficha_equipamento`, as duas travas e a função do gatilho da ficha como na `0226`.

### Migration `0228` — ficha_emissao (PDF antes da validação)

Registra quem emitiu cada PDF de ficha ainda não validada. Exige aplicar no banco.

- **Tabela `ficha_emissao`**, só de acréscimo (modelo da `ficha_decisao`, `0182`): sem chave estrangeira para a ficha (a linha sobrevive a apagar a ficha), guarda código, ensaio, cliente, obra, situação e versão da ficha no momento, quem emitiu e quando. Situação aceita: as seis diferentes de `validado`. Leitura por quem vê a ficha, incluindo o laboratório nas obras dele; `anon` e `public` nada; `authenticated` sem insert, update nem delete.
- **Função `registrar_emissao_ficha(p_ficha uuid)`** (`security definer`): é o único caminho de escrita. Recusa com 42501 quem não vê a ficha, e quem não preenche a ficha quando ela não está reprovada; ficha reprovada aceita todo papel que vê fichas (leitor incluso). Ficha validada: 23514 (o PDF validado não se registra).
- Guardas C1339 (`laboratorio_sem_leitura`) e C260 (`leitor_sem_escrita_*`) cobrem a tabela nova.

Casos C1355 a C1361 na suíte de acesso (total 1224). Desfazer: apagar a função e a tabela.

## Não conformidade que renasce (`0229`)

Corrige o defeito em que a ficha reprovada de novo não abria NC quando a NC anterior da mesma ficha já tinha terminado: o índice único por origem (`ux_tarefa_origem_obra`) contava a NC encerrada ou cancelada, e o aviso de "NC aberta" saía com o número velho. Exige aplicar no banco.

- **Índice por origem.** Para tarefa de tipo `nc`, o índice só vale enquanto a NC não terminou (`etapa_nc` diferente de `encerrada` e `cancelada`). Qualquer outro tipo de tarefa (lote, pendência, manual) mantém a regra de antes. Duas reprovações ao mesmo tempo seguem barradas pelo próprio índice (23505); a aplicação reaproveita a NC aberta que ganhou.
- **Ligação com a NC anterior.** Colunas novas em `tarefa_nc`: `nc_anterior_id` (gravada pelo gatilho de criação: a última NC terminada, não apagada, da mesma origem; ninguém a escolhe), `cancelado_por`, `cancelado_em` e `ficha_medidas_hash`. A ligação é chave estrangeira composta `(nc_anterior_id, tenant_id, obra_id)` para `tarefa(id, tenant_id, obra_id)` (índice único novo `ux_tarefa_id_tenant_obra`), o que garante o mesmo cliente e a mesma obra; uma NC não aponta para si mesma. A chave não tem `on delete`, então NC que já tem sucessora não se apaga de verdade (o sistema usa exclusão lógica). Como há agora duas relações entre `tarefa` e `tarefa_nc`, a leitura pelo serviço de dados precisa da dica `tarefa_nc!tarefa_nc_tarefa_id_fkey(...)`.
- **Cancelada.** Ao cancelar, o gatilho grava quem, quando e `ficha_medidas_hash`, o resumo (md5) dos valores medidos da ficha (`resultado_bruto`) naquele momento, pela função `ficha_medidas_hash(ficha text)`. O resumo guarda só números e texto que é número (vírgula vira ponto, zeros à direita saem); ignora texto livre, valores nulos e a ordem das chaves; cabeçalho da ficha (`atributos`) não conta. A aplicação compara o resumo atual com o guardado: igual, não abre NC; diferente, abre outra ligada à cancelada. Cancelada de antes da `0229` não tem resumo e, por isso, abre outra NC na próxima reprovação. Encerrada abre outra a cada reprovação, mesmo com valores iguais.
- **Trilha de auditoria.** Gatilho `trg_audit_tarefa_nc` grava `tarefa_nc` em `auditoria` (entidade = `tarefa_id`; disposição, causa, ação, prova e motivo entram como estão). Quem lê não muda: só o administrador do cliente e o da plataforma leem essas linhas; `tarefa_nc` não entra na lista de tipos que os demais papéis veem (`auditoria_ids_visiveis`), e nenhum papel apaga linha de auditoria.
- **Fora desta migration:** segunda pessoa no cancelamento, contestação da fiscalização, responsável automático e prazo de 7 dias.

Casos C1380 a C1387 na suíte de acesso e `db/tests/nc_renascimento_test.sh` (banco descartável: aplica a `0229` sobre NC já terminadas e testa sessões simultâneas). Desfazer: recolocar o índice `ux_tarefa_origem_obra` sem a condição de etapa (falha se já houver duas NC da mesma origem), apagar o gatilho `trg_audit_tarefa_nc` e a função `fn_auditoria_tarefa_nc`, recolocar as funções `tarefa_nc_depois_insert` e `tarefa_nc_antes_update` como na `0001`, e apagar as colunas, a chave composta e `ficha_medidas_hash`.

## Não conformidade, segunda entrega (`0230`)

Cancelar NC passa a exigir uma segunda pessoa; a NC automática ganha responsável e prazo próprios; voltar etapa exige motivo; a marca dos valores medidos passa a cobrir o cabeçalho da ficha. Exige aplicar no banco. O cabeçalho do arquivo da migration tem as regras, os limites conhecidos e o passo a passo para desfazer.

- **Cancelamento por pedido.** Tabela `nc_cancelamento_pedido` (só acréscimo; a decisão grava uma vez; ninguém a apaga). Categoria fechada: `erro_digitacao`, `duplicada`, `ensaio_invalido`, `limite_errado` (CHECK no banco e constante `CATEGORIAS_CANCELAMENTO_NC` no código, com teste de paridade). Motivo e evidência (texto) obrigatórios; "duplicada" aponta outra NC da mesma obra, não cancelada. Um pedido em conferência por NC (índice único parcial). Nenhum papel escreve direto: as funções `nc_cancelamento_pedir`, `nc_cancelamento_decidir` e `nc_cancelamento_retirar` (SECURITY DEFINER, fechadas para `public` e `anon`) são o único caminho. Quem decide é outro gestor da obra ou o administrador do cliente, nunca quem pediu; a decisão aceita cancela a NC na mesma transação. `nc_outros_decisores(NC)` conta quem poderia conferir (zero: a tela avisa e a NC fica aberta). Não contam como "outra pessoa" nem como responsável automático quem não consegue entrar (conta banida ou convite pendente), pelo mesmo critério do último administrador (`administrador_pode_entrar`, `0194`); se o esquema de login não existe ou não se lê, a pessoa conta (nunca bloqueia o nascimento da NC). Confirmar "duplicada" relê a NC apontada: cancelada ou excluída recusa (23514), e duas NC que se apontam, confirmadas ao mesmo tempo, travam as duas NC sempre na mesma ordem (por id): uma só é cancelada. Apagar a conta de quem pediu, decidiu ou voltou a NC só zera o nome na linha (a única mudança que as travas de acréscimo aceitam, e só pela chave estrangeira).
- **Trava no gatilho de etapa.** `tarefa_nc_antes_update` só aceita `cancelada` com pedido aceito de outra pessoa, para qualquer usuário (administrador e conexão do dono incluídos). Encerrar com pedido em conferência é recusado; a NC que termina ou é excluída fecha o pedido que sobrar como "retirado pelo sistema".
- **Voltar etapa.** Exige `tarefa_nc.motivo_retorno`; o gatilho grava `tarefa_nc_retorno` (de, para, motivo, quem, quando; só acréscimo) e limpa o rascunho.
- **Responsável e prazo da NC automática.** Só para NC nascida de ficha reprovada (a origem é o id de uma ficha da mesma obra). Responsável: quem reprovou, se é gestor da obra; senão o gestor mais antigo da concessão; senão o administrador mais antigo do cliente; senão ninguém. Prazo: hoje (data de São Paulo) mais `tenant.prazo_nc_automatica_dias` (padrão 7, de 1 a 90; só o administrador do cliente altera). NC manual e NC de usina ou descarga seguem em 15 dias.
- **Marca dos valores medidos.** `ficha_medidas_hash_v2` soma os números do cabeçalho (`atributos`) à marca antiga; `nc_ficha_mudou_desde_cancelamento(NC)` compara com a marca que a NC tem (NC cancelada antes da `0230` só tem a antiga e segue comparada com a fórmula antiga).

Casos C1388 a C1402 na suíte de acesso (total 1247) e `db/tests/nc_segunda_entrega_test.sh` (banco descartável: aplica a `0230` sobre NC canceladas antigas e testa decisões simultâneas).

## Contestação e pedido de reabertura de não conformidade (`0242`)

Quem só acompanha a obra (papel leitor: fiscalização, concessionária) contesta a NC, ou pede a reabertura da NC encerrada ou cancelada, por escrito. Exige aplicar no banco antes do aplicativo. Só acrescenta: nada muda de etapa.

- **Pedido.** Tabela `nc_contestacao` (só leitura para os papéis do aplicativo; os dados do pedido não mudam e a resposta grava uma vez). `nc_contestar(NC, texto)` aceita só quem passa em `pode_contestar_nc(obra)`: enxerga a obra e não escreve nela. Um pedido sem resposta por pessoa e NC (índice único parcial).
- **Prazo.** Data do pedido (São Paulo) mais `tenant.prazo_resposta_contestacao_dias` (padrão 7, de 1 a 90; só o administrador do cliente altera; vale para os pedidos seguintes).
- **Resposta.** `nc_contestacao_responder(pedido, aceitar, resposta)`: gestor da obra ou administrador, nunca quem contestou; a resposta é obrigatória. Aceito em NC terminada, abre NC nova ligada à antiga na mesma transação, ou aponta a que já trata o caso. Em NC aberta, só registra a resposta.
- **Linha do tempo.** `nc_linha_do_tempo(NC)` junta abertura, trocas de etapa (da trilha de auditoria) e NC ligadas, para quem enxerga a NC.

Casos C1513 a C1518 na suíte de acesso. Desfazer: apagar as funções, a tabela e a coluna do prazo.

## Resumo semanal e indicadores de não conformidade (`0243`)

Exige aplicar no banco antes do aplicativo. Só acrescenta.

- **Resumo.** `nc_resumos_semanais_reservar()` devolve quem recebe e o que contar (canceladas e que voltaram na semana anterior; vencidas de qualquer semana), só para o papel leitor ativo e só das obras que ele enxerga. Vale de segunda-feira às 7 h de São Paulo até quarta-feira. Uma linha por pessoa e semana impede repetição, com várias instâncias; o envio que falhou volta depois de 50 minutos. `nc_resumo_semanal_confirmar` e `nc_resumo_semanal_concluir` gravam o resultado; `rotinas_situacao()` ganha `resumo_semanal_nc`.
- **Indicadores.** `nc_indicadores(obra, mês)` devolve só contagens; a tela faz a divisão.

Casos C1519 a C1523 na suíte de acesso. O cabeçalho da migration tem as regras e como desfazer.

## Reserva de códigos de testemunho (`0231`)

O escritório reserva um bloco de códigos (`CPA-0001`, `CPA-0002`...), imprime as etiquetas e leva para o campo; depois cadastra o testemunho escolhendo o código reservado. Exige aplicar no banco. O cabeçalho da migration tem as regras. A tela de cadastro usa essas regras (seção "Cadastro e extração do testemunho pela tela", abaixo).

- **Tabela `testemunho_codigo_reserva`.** Um código por linha, `numero` e `codigo` únicos por concessão, `lote_id` igual para os códigos de uma mesma chamada. Usa o contador `testemunho_contador` da `0225`: um contador por concessão, que nunca volta. O usuário só lê (concessões a que tem acesso; laboratório não lê); escrever é só pelas funções abaixo. Trilha em `auditoria`. Gatilho de guarda: identidade imutável; reserva usada ou anulada não muda; apagar só em cascata (apagar a concessão).
- **`testemunho_reservar_codigos(concessão, quantidade)`.** Quem escreve na concessão (`pode_escrever_projeto`: dono, administrador, gestor, operador). De 1 a 50 por chamada. Cada código avança o contador uma vez, com a linha do contador travada: duas reservas ao mesmo tempo não repetem nem pulam número. Número que já virou código de testemunho cadastrado é pulado.
- **`testemunho_anular_codigo(reserva, motivo)`.** Só gestor, administrador ou dono (`pode_anular_codigo_testemunho`). Motivo obrigatório, até 500 caracteres. Reserva usada ou já anulada é recusada. Anulado nunca é reaproveitado e o contador não recua.
- **Lista de "sem uso há mais de 30 dias".** Não é objeto do banco: é consulta do aplicativo (reservado, sem testemunho ligado, não anulado, mais de 30 dias).
- **Consumo do código reservado (no próprio banco).** O gatilho `fn_sondagem_testemunho_codigo` (da `0225`, trocado na `0231`) olha, ao cadastrar testemunho (ou trocar o tipo para testemunho), se o código que veio é de uma reserva da mesma concessão. Reserva livre: trava a linha (`for update`), mantém o código e não anda o contador. Reserva usada ou anulada: recusa (23514, "Este código de testemunho já foi usado por outro testemunho." / "Este código de testemunho foi anulado e não pode ser usado."). Sem reserva com esse código: tudo como antes (o código que veio é ignorado e o contador gera outro). Um gatilho DEPOIS (`fn_sondagem_testemunho_reserva_usar`) marca `sondagem_id` e `usado_em` na mesma transação (a chave estrangeira precisa da linha já gravada). Cadastro desfeito deixa a reserva livre. Limites: o gatilho de guarda aceita livre para usada por qualquer sondagem da concessão, sem checar tipo nem código (quem tem a conexão do dono do banco pode marcar à mão); reserva usada por testemunho excluído de forma lógica continua usada.
- **Outro tipo não toma código reservado.** A mesma função recusa (23514, "Este código de testemunho está reservado para uma etiqueta. Use outro código.") investigação de outro tipo cujo código seja de uma reserva da concessão (livre, usada ou anulada) que não seja da própria sondagem. No UPDATE só confere quando código, tipo ou concessão mudaram, para não travar a edição de registro antigo. A troca de tipo para testemunho leva o código reservado no mesmo comando.
- **Anular não revela reserva alheia.** `testemunho_anular_codigo` lê a concessão sem trava, confere quem pergunta, só então trava a linha e relê. Uuid que não existe, reserva de outro cliente e reserva vista por laboratório dão P0002; membro da concessão sem papel de gestor dá 42501.
Casos C1403 a C1422 na suíte de acesso e `db/tests/testemunho_reserva_concorrencia_test.sh` (banco descartável: várias sessões reservando e cadastrando ao mesmo tempo; também prova que 8 cadastros simultâneos com o mesmo código reservado deixam passar só um).

## Cadastro e extração do testemunho pela tela

Sem migration: a tela usa o que as migrations `0224`, `0225` e `0231` já têm.

- **Código.** No cadastro, o escritório escolhe um código reservado livre da concessão (`testemunho_codigo_reserva` com `sondagem_id` e `anulado_em` vazios) ou "Gerar código pelo sistema". Sem escolha, a tela não envia o código e o gatilho gera (`CPA-0001`...). Depois de salvar, a tela mostra o código que o banco devolveu. Na edição o código é só leitura.
- **Local no pavimento.** `pav_pista`, `pav_tipo_pista`, `pav_faixa` e `pav_sentido` na sondagem do tipo testemunho (também aceitos em `pavimento`). Opcionais no rascunho; para conferir, o banco exige os quatro, mais lado LD ou LE quando a faixa é acostamento.
- **`testemunho_dado`.** Uma linha por testemunho. A tela grava com `upsert` por `sondagem_id`, sempre só as colunas do passo: produção (`data_camada`, `carga_nota_fiscal`, `traco_dosagem`), extração (`extraido_em`, `extraido_por`) e fechamento (`tapado_em`, `tapado_por`, `tapamento_material`, os três juntos). Um passo não apaga o outro.
- **Extração.** O banco recusa `extraido_em` sem anexo do tipo `foto_pista_testemunho` (23514). A tela só aceita foto de pista e foto de fechamento (`foto_tapamento`) em imagem.
- **Fechamento.** `tapado_em` e `tapamento_material` andam juntos; o banco recusa fechamento sem extração ou antes dela (`testemunho_dado_tapado_apos_extraido`). A foto do fechamento não trava: a tela só avisa.
- **Horário.** `extraido_em` e `tapado_em` são `timestamptz`. A tela trabalha em horário de Brasília: o campo "data e hora" vira instante com `-03:00` (`OFFSET_BRASILIA`) e volta em Brasília (`FUSO_PADRAO`). Funções em `app/lib/domain/testemunho/extracao.ts`.
- **Reabrir testemunho extraído.** Existe desde a `0232` (seção abaixo). Antes dela não havia: qualquer escritor zerava `extraido_em` direto, sem motivo nem histórico.

## Reabrir testemunho extraído por engano (`0232`)

Só o gestor ou o administrador reabre, com motivo escrito. Exige aplicar no banco. O cabeçalho da migration tem as regras e os limites.

- **Tabela `testemunho_reabertura`.** Um registro por reabertura: cliente, concessão, testemunho, extração e fechamento antigos (data, quem, material), motivo (1 a 500 caracteres), quem reabriu e quando. O usuário só lê (membro da concessão; laboratório e outro cliente leem zero). Escrever é só pela função abaixo. Gatilho de guarda: só acrescenta; alterar ou apagar é recusado, e só a cascata (apagar a sondagem, a concessão ou o cliente) e a chave estrangeira que zera a pessoa apagada passam. Trilha em `auditoria`.
- **`pode_reabrir_testemunho(concessão)`.** Dono, administrador ou gestor do vínculo da concessão, ou administrador do cliente. Mesmos papéis de `pode_anular_codigo_testemunho`, em função própria. A tela e a action usam `podeReabrirTestemunho` (`app/lib/auth.ts`); a matriz de `/admin/permissoes` tem a linha.
- **`testemunho_reabrir(testemunho, motivo)`.** Tudo numa transação. Testemunho que não existe, de outro cliente ou visto por laboratório dá a mesma resposta (P0002); membro sem papel dá 42501. Trava a linha de `testemunho_dado` (`for update`) e relê: recusa (23514) se não está extraído, se qualquer peça está em `testemunho_remessa_item` ("Retire a peça da remessa antes de reabrir.") ou se o motivo é inválido. Grava o histórico e deixa em branco `extraido_em`, `extraido_por`, `tapado_em`, `tapado_por` e `tapamento_material`. Ficam como estão: fotos, código, letras das camadas e dados de produção.
- **Trava de extração.** Com `extraido_em` preenchido, ele e `extraido_por` não mudam nem viram nulos, e a linha não se apaga, para nenhum usuário do aplicativo. A saída é a função acima, que liga a variável de transação `estrata.reabrindo`; o gatilho só libera quando ela está ligada **e** o papel efetivo é o dono da tabela (dentro da função, definer). Quem entra pela API é `authenticated` e não passa, mesmo ligando a variável à mão. O dono do banco passa se ligar a variável: a trava não vale contra quem administra o banco. A troca de testemunho de uma sondagem para outra (`sondagem_id`) não é travada (já era aceita e tem teste, C1306).
- **Corrida entre peça e reabertura.** `fn_testemunho_remessa_item_valida` lê a linha de extração com `for share`: pôr a peça na remessa e reabrir ao mesmo tempo esperam um pelo outro, nos dois sentidos, e a segunda operação relê e é recusada. Duas reaberturas ao mesmo tempo deixam um histórico só.
- **Tela.** O botão "Reabrir testemunho" aparece no painel de extração só para quem `podeReabrirTestemunho` e só com o testemunho extraído. O diálogo exige o motivo e diz o que volta a ficar em branco e o que fica. A recusa do banco aparece no diálogo (peça em remessa: retirar a peça primeiro). Abaixo do painel, a lista das reaberturas (quem, quando, motivo e as datas antigas).

Casos C1423 a C1431 na suíte de acesso (total 1276) e `db/tests/testemunho_reabertura_concorrencia_test.sh` (banco descartável: duas sessões reais, peça e reabertura nos dois sentidos, e duas reaberturas juntas).

## Concreto moldado na obra: moldagem e cilindros (`0234`)

O corpo de prova de concreto moldado na obra tem código próprio, diferente da peça extraída da pista: um código por moldagem (`CPC-0001`) e um número por cilindro (`CPC-0001-1`, `CPC-0001-2`). Exige aplicar no banco. Esta migration entrega só o banco e a camada de dados (`app/lib/concreto/`, `app/lib/domain/concreto/`); tela e etiqueta vêm depois.

- **`concreto_contador`.** Um contador por concessão, no modelo de `testemunho_contador`: RLS ligada, sem política de acesso e sem privilégio. O gatilho `fn_concreto_moldagem_antes` grava com `insert ... on conflict do update`, que trava a linha: moldagens simultâneas na mesma concessão nunca recebem o mesmo número. Prova com conexões reais: `db/tests/concreto_concorrencia_test.sh`.
- **`concreto_moldagem`.** Cliente, concessão, obra, código (gerado pelo banco; o código informado é ignorado; não muda), peça concretada (obrigatória, até 200 caracteres), data e hora opcional, fck em MPa (maior que zero), nota fiscal ou caminhão (até 100), observação (até 2000), exclusão lógica (`excluido_em`). `ultimo_cilindro` guarda o último número de cilindro dado: número apagado não volta.
- **`concreto_cilindro`.** Moldagem, número (dado pelo banco, de 1 a 50, não muda), idade prevista em dias (1 a 36500, digitada por quem moldou; nenhuma idade vem de norma) e data prevista de rompimento = data da moldagem + idade (o gatilho refaz a conta em toda gravação; mudar a data da moldagem refaz a dos cilindros). Ligação opcional à ficha de rompimento: `ficha_id` e `ficha_posicao` (`cp1` ou `cp2`, as colunas da tabela de corpos de prova da FE07 e da FE08), posição única por ficha.
- **Regras da ligação.** Ficha que o usuário não pode preencher (ou que não existe): 42501, sem dizer qual. Ficha de outra obra, de outro tipo (só FE07 e FE08), excluída, fora de rascunho, em coleta ou em ensaio: 23514. Os cilindros de uma mesma ficha são da mesma moldagem e da mesma idade. Ficha validada, reprovada ou repetida trava a ligação (não solta nem troca); ficha descartada ou excluída solta. Cilindro ligado não muda de idade nem se apaga; moldagem com cilindro ligado não muda de data nem de obra, nem se exclui ou se apaga.
- **`concreto_criar_moldagem(...)`.** Cria a moldagem e de 1 a 50 cilindros numa transação só. Função "invoker": vale a RLS de quem chama. Só `authenticated` executa.
- **Acesso.** Membros da concessão leem e gravam; apagar de verdade só o administrador do cliente. Leitor não grava (três travas `leitor_sem_escrita_*`). O laboratório lê moldagem e cilindros da concessão dele (não vê moldagem excluída) e liga o cilindro à ficha que pode preencher, mas não cria nem edita moldagem nem cilindro (`fn_concreto_cilindro_so_ligacao`, no padrão da `0226`). Anon sem privilégio. Trilha em `auditoria` nas duas tabelas.
- **Limites conhecidos.** Ficha com cilindro ligado não se apaga de verdade (chave estrangeira); a ficha é excluída de forma lógica. "Estado terminal" foi lido como validado, reprovado ou repetido; ficha descartada solta a ligação. Os tetos de tamanho e a idade máxima são limites técnicos, não de norma. A FE08 não recebe fck da moldagem (o campo dela é `fctm_projeto_mpa`).

Telas: `/concreto` (lista e cadastro), `/concreto/[id]` (cilindros e ligação à ficha) e `/etiquetas/concreto` (etiqueta de 60 × 40 mm por cilindro). Estão no `CHANGELOG.md`.

Casos C1470 a C1484 na suíte de acesso e `db/tests/concreto_concorrencia_test.sh` (banco descartável; não está ligado ao fluxo do GitHub, como os `testemunho_*_concorrencia_test.sh`). A `0235` muda parte das regras acima (cilindro ligado agora aceita correção de data e de idade) e acrescenta as de baixo.

## Concreto moldado: corrigir e cancelar a moldagem (`0235`)

Moldagem cadastrada com dado errado se corrige, com motivo; cadastrada por engano, se cancela, com motivo. Nada se apaga. Exige aplicar no banco.

- **Histórico.** Tabela `concreto_moldagem_historico`: uma linha por correção ou cancelamento, com o motivo (de 1 a 500 caracteres), `antes` e `depois` em jsonb só com o que mudou (nomes das colunas; as idades vão em `idades`, por número do cilindro), quem e quando. Só acréscimo (gatilho `fn_concreto_moldagem_historico_guarda`); lê quem lê a moldagem; o laboratório não lê. Escrita só pelas duas funções abaixo.
- **`concreto_corrigir_moldagem(...)`.** Função `security definer` com `search_path` vazio. Quem escreve na concessão corrige (operador, gestor, administrador); leitor e laboratório não. Corrige peça, data, hora, fck, nota fiscal, observação e a idade de cada cilindro (`p_idades`: objeto `{"1": 7, "2": 28}` com todos os cilindros), mesmo com cilindro ligado a ficha. Recusa: sem motivo ou com mais de 500 (23514), nada mudou (23514), moldagem cancelada (23514), idades inválidas (23514), cilindros da mesma ficha com idades diferentes ("corrija a idade dos dois juntos", 23514), sem papel (42501), moldagem que o usuário não vê, de laboratório ou de outro cliente (P0002). A obra não muda e a moldagem com cilindro ligado não se exclui. Trava os cilindros e depois a moldagem, na mesma ordem do gatilho de ligação, para correção e ligação ao mesmo tempo não travarem uma à outra.
- **A ficha não muda.** A correção só mexe no cadastro. A ficha de rompimento guarda os valores de quando foi aberta; ficha validada fica como está. As telas mostram o aviso de divergência (regra pura em `app/lib/domain/concreto/divergencia.ts`): só para o campo que uma correção mudou e que hoje difere da ficha.
- **`concreto_cancelar_moldagem(p_moldagem, p_motivo)`.** Só o administrador do cliente ou o gestor da obra (42501 para os outros; é a regra de validar ficha, `podeCancelarMoldagem` em `app/lib/auth.ts`). Recusa se algum cilindro está ligado a ficha que não é descartada nem excluída ("solte o cilindro antes"). A moldagem ganha `cancelada_em` e `cancelada_por`; some da lista normal; não muda, não recebe cilindro, ligação nem idade nova e não se apaga; o código não volta. Soltar o cilindro segue possível.
- **Grants.** `update` direto em `concreto_moldagem` e em `concreto_cilindro` sai de `authenticated`; sobra `update (ficha_id, ficha_posicao)` no cilindro, que é a ligação. O aplicativo antigo continua ligando e soltando.
- **Limite conhecido.** Inserir cilindro novo direto no banco durante uma correção pode dar 40P01 (deadlock); o aplicativo não faz isso.

Casos C1485 a C1491 da suíte de acesso (total 1299), com os casos C1473, C1474, C1478, C1479 e C1484 ajustados, porque a API não faz mais `update` direto em moldagem nem em idade de cilindro. `db/tests/concreto_concorrencia_test.sh` ganhou a seção 3: corrigir, cancelar e ligar ao mesmo tempo, nos dois sentidos, e duas correções juntas.

## Logo branca do cliente (`0236`)

Coluna `tenant.logo_branca_url`, vazia para todos os clientes: endereço da logo branca, para a barra esquerda escura. Vazia, a barra mostra a logo padrão em negativo. Quem grava é só a ação de envio de logo do aplicativo, pela conexão do dono do banco; quem lê é quem já lê a linha do cliente. Exige aplicar no banco **antes** do aplicativo novo, que lê a coluna em toda tela; o aplicativo antigo a ignora. Caso C1492 da suíte de acesso (total 1300).

## Autor das mudanças da empresa (`0237`)

Mudança em `tenant` sai na trilha `auditoria` com o cliente (a própria linha) e com o autor. Antes os dois ficavam nulos: a tabela não tem `tenant_id`, e o aplicativo grava a empresa pela conexão do dono, sem sessão. O gatilho `trg_audit_tenant` passa a usar `fn_auditoria_tenant`, que toma o autor da sessão (`auth.uid()`) e, só na falta dela, de `app.autor`. O aplicativo informa esse valor na mesma transação (`app/lib/admin/tenant/gravar.ts`): toda gravação nova em `tenant` pela conexão do dono deve passar por ali. As linhas antigas não mudam.

O administrador do cliente lê essas linhas; o Master as lê dentro do cliente, como nas outras tabelas. Aplicar **antes** do aplicativo novo; o antigo segue salvando, sem o autor. Casos C1493 a C1495 da suíte de acesso (total 1303).

## Contratos, serviços e histórico de preço (`0270`)

A `0270` cria quatro tabelas: `contrato`, `contrato_servico`, `contrato_servico_preco` e `usuario_empresa`. Todas têm `tenant_id`, auditoria e política de acesso.

- **`contrato`**: pertence a uma concessão (`projeto_id`) e a exatamente uma empresa, empreiteira ou usina. O número é único na concessão. A vigência vale até o fim do dia do `vig_fim`, no fuso America/Bahia (`contrato_vigente`). Encerrar grava `encerrado_em` e o motivo.
- **`contrato_servico`**: serviço do contrato, com código, descrição, unidade (`m`, `m2`, `m3`, `t`, `tkm` ou `vb`) e quantidade. O mesmo código repete com outro aditivo (aditivo de quantidade é linha nova). Depois que o serviço tem preço, código, unidade e aditivo não mudam.
- **`contrato_servico_preco`**: um preço por serviço e por data-base. A tabela só aceita linha nova: ninguém altera nem apaga. Preço maior que zero, até 4 casas.
- **`usuario_empresa`**: liga uma pessoa a uma empreiteira ou a uma usina. Cada pessoa liga a uma só empresa. Só o administrador do cliente grava, e cada mudança fica na auditoria.

Quem lê e quem grava: o administrador do cliente e o gestor da concessão leem e gravam (função `projetos_ve_preco`). A pessoa ligada à empresa lê o contrato, os serviços e os preços da empresa dela (função `contratos_da_empresa`) e lê também a linha da própria usina (política `usina_select_empresa`), e nunca grava. O laboratório não lê e o visualizador não grava (políticas restritivas). Operador, apontador e fiscal da usina não leem.

Outros objetos: `usinas_da_pessoa` (usinas ligadas à pessoa), `contrato_servico_vigente` (visão com o preço da maior data-base de cada serviço; respeita o acesso de quem consulta) e `contrato_importar_servicos(contrato, data_base, linhas)`. Esta função cria o serviço que não existe e acrescenta o preço da data-base; serviço que já existe só recebe o preço, sem mudar descrição, unidade nem quantidade. Tudo ou nada. Ela recusa preço com mais de 4 casas e quantidade com mais de 3, em vez de arredondar.

Telas: `/contratos` e `/contratos/[id]` (menu Contratos) e, na ficha do usuário em `/admin/usuarios/[id]`, o bloco "Empresa da pessoa". A planilha importada é `.xlsx`, primeira aba, com os títulos `codigo`, `descricao`, `unidade`, `quantidade`, `preco` e, se houver, `aditivo`; a tela confere o arquivo antes de gravar e a data-base dos preços vale para todas as linhas. O roteiro de tela `e2e/casos/43-contratos.spec.ts` percorre o fluxo. Aplicar **antes** do aplicativo novo.

## Valor da produção e da medição restrito (`0271` e `0272`)

Só o administrador do cliente e o gestor da obra leem e gravam `producao_etapa.valor_unitario` e `periodo_medicao.valor_acumulado`. A `0271` (aditiva) cria `pode_ver_valor_obra`, as visões `vw_producao_valor` e `vw_periodo_valor`, a função `producao_definir_valor` e o gatilho `trg_pm_valor_ao_fechar`: ao mudar o status do período para `fechado`, o banco soma `quantidade * valor_unitario` da produção não excluída e grava o total (zero sem produção); ao voltar para `aberto`, limpa o valor. A `fn_sync_status_update` devolve o valor só a quem o vê. A `0272` tira de `authenticated` o `select`, `insert` e `update` das duas colunas e confere o privilégio efetivo (`has_column_privilege`), abortando se sobrar algum. Ordem: `0271`, publicar o aplicativo, `0272` (a `0272` saiu numa entrega à parte, depois do aplicativo no ar). Depois da `0272`, `select *` nessas duas tabelas dá 42501. A `0273` fecha uma corrida: o gatilho `fn_producao_periodo_aberto` passa a travar o período com `for share` (pela função `fn_periodo_status_travado`), então lançar produção e fechar o período não se cruzam mais. Quem chega depois espera o outro confirmar: o lançamento depois do fechamento é recusado com `23514`, e o fechamento depois do lançamento soma o lançamento. Casos C1669 a C1681 da suíte de acesso (total 1492). Nas telas de produção (`/producao` e `/producao/[periodoId]`), quem não vê valor não tem o campo "Valor unitário", as colunas de valor, o quadro "Valor total" nem a coluna "Valor acumulado": as consultas do aplicativo listam as colunas e só pedem o valor pelas visões quando `podeVerValor` é verdadeiro. O lançamento do operador nasce sem valor. Quem vê valor informa ou altera na lista, pelo botão "Informar valor" ou "Alterar valor" da linha, só com o período aberto: a ação do servidor confere `podeVerValor` e chama `producao_definir_valor` (o banco recusa com `42501` quem não pode, `23514` período que não está aberto e `22023` mais de 2 casas). Ao fechar o período, a confirmação diz quantos lançamentos estão sem valor (só para quem vê valor); o aviso não impede o fechamento. O roteiro `e2e/casos/43-contratos.spec.ts` confere que o operador não vê o campo nem o botão e que o gestor informa o valor na linha.

## Nota fiscal de ligante por arquivo (`0274`)

A `0274` (aditiva; o aplicativo antigo segue funcionando) prepara o banco para gravar a nota a partir de um arquivo XML ou PDF. `nota_fiscal` ganha colunas opcionais: `chave_acesso`, `serie`, `modelo`, `emitente_cnpj`, `emitente_nome`, `data_emissao` (com hora), `natureza_operacao`, os valores do documento (`valor_produtos`, `valor_frete`, `valor_seguro`, `valor_desconto`, `valor_outros`, `valor_icms`, `valor_icms_st`, `valor_ipi`, `valor_pis`, `valor_cofins`, `valor_total`), o transporte (`frete_modalidade`, `transportador_nome`, `transportador_documento`, `veiculo_placa`, `veiculo_uf`, `peso_liquido_kg`, `peso_bruto_kg`, `volumes`), `origem` (`manual`, `xml` ou `pdf`; padrão `manual`) e `arquivo_sha256`. Os `check` conferem só o formato: chave com 44 dígitos, CNPJ com 14, resumo com 64 hexadecimais. O banco não calcula dígito verificador.

A tabela `nota_fiscal_item` guarda os itens (número do item, código, descrição, NCM, CFOP, unidade, quantidade, valor unitário, valor total, ICMS, IPI, PIS e COFINS). Tem as mesmas políticas da nota (`nfi_select`, `nfi_write`, `so_quem_ve_relatorios`, `laboratorio_sem_leitura`, `leitor_sem_escrita_*`), a mesma auditoria e a trava de obra parada (`OB001`). Cliente e obra do item são os da nota (chave estrangeira composta) e o item apaga junto com ela. O fiscal da usina continua só com `vw_nota_fiscal_usina`, que não mudou: sem coluna nova, item nem arquivo.

Repetição: a chave de acesso é única no cliente (`uq_nf_tenant_chave`). A regra `uq_nf_obra_numero` passou de `(obra_id, numero)` para `(obra_id, numero, CNPJ do emitente ou vazio)`: duas empresas com o mesmo número de nota não se bloqueiam, e a nota digitada sem CNPJ se comporta como antes.

A função `nota_fiscal_gravar_arquivo(p jsonb) returns uuid` (`security invoker`: valem as políticas de quem chama; sem acesso para `anon` nem `public`) grava em uma transação só. Com `p.acao = 'criar'` cria a nota na obra `p.obra_id` com os itens de `p.itens`. Com `p.acao = 'completar'` preenche só o campo que a nota `p.nota_id` tem vazio (nunca troca valor gravado; a `origem` também fica) e acrescenta os itens. Cliente, obra, autor e identificador nunca vêm do corpo. Erros: `22023` entrada inválida, `23505` nota ou item repetido, `23514` formato, `P0002` nota não encontrada, `42501` sem permissão, `OB001` obra pausada ou encerrada. Casos C1682 a C1690 da suíte de acesso (total 1501).

Uso pelo aplicativo (tela `/nfe/importar`, roteiro `e2e/casos/44-nota-fiscal-arquivo.spec.ts`): o aplicativo novo lê as colunas e a tabela da `0274`, então **aplique a `0274` antes de publicar o aplicativo novo** (o antigo segue funcionando com ela). O arquivo original não tem tabela própria: vai para a pasta `nfe-anexos` do armazenamento e para `anexo` (tipo da entidade `nota_fiscal`), e o resumo `sha256` do arquivo fica na nota. O aplicativo só chama `nota_fiscal_gravar_arquivo` depois de subir o arquivo e remove o arquivo se a função falhar.

## Nota fiscal de ligante ligada ao pedido, fornecedor homologado e CNPJ aceito (`0275`)

Exige aplicar no banco antes do aplicativo novo. O aplicativo anterior segue funcionando com ela: `nota_fiscal_gravar_arquivo` e as funções da chegada mantêm a assinatura. Só mudam dois comportamentos para ele: o pedido a fornecedor desmarcado é recusado (no início todos os fornecedores estão marcados) e a chegada passa a manter a nota da entrega. **Regra:** pelo aplicativo novo, a nota de ligante só grava ligada a um pedido em aberto de fornecedor homologado, e já cria a entrega "a caminho" desse pedido. A nota nunca soma no saldo: só a chegada confirmada soma.

- **Fornecedor homologado.** `fornecedor.homologado_ligante` (`boolean not null default true`). Vale para ligante e emulsão; o nome diz a que vale porque `fornecedor` também guarda proprietário de jazida. Os fornecedores que já existem ficam marcados. O gatilho `trg_fornecedor_homologacao_guarda` deixa só o administrador do cliente (`is_tenant_admin()`) mudar a marca (`42501` para os outros). Quem não é administrador cria o fornecedor sempre desmarcado. O gatilho também dispara ao mudar `cnpj` ou `ativo`: quando quem não é administrador troca o CNPJ de um fornecedor marcado (só os dígitos contam) ou reativa um cadastro inativo, a marca cai para falso, sem recusar a edição; o administrador não perde a marca. O dono do banco passa (mesmo teste da `0232`, pelo dono da tabela).
- **CNPJ aceitos.** `tenant_cnpj_aceito`: CNPJ (14 dígitos) e razão social aceitos como destinatário da nota, únicos por cliente. Todos leem, menos o laboratório; só o administrador do cliente inclui e apaga (sem `update`: mudar a razão social é apagar e incluir). Tem auditoria (`fn_auditoria`) e as travas de leitor e de laboratório. A migration semeia a lista com o CNPJ do cadastro do cliente (só dígitos, se tiver 14) e o nome do cliente como razão social; o gatilho `trg_tenant_cnpj_aceito_semente` faz o mesmo para cliente criado depois.
- **Destinatário na nota.** `nota_fiscal.destinatario_cnpj` (14 dígitos) e `destinatario_nome` (até 300 caracteres), opcionais. `nota_fiscal_gravar_arquivo` os grava ao criar e os completa quando vazios; o resto do corpo é o da `0274`.
- **Pedido em aberto.** O pedido não está encerrado e o recebido confirmado é menor que a quantidade pedida. Recebido = soma do peso do último registro não anulado de cada entrega não cancelada. Pedido com caminhão a caminho continua em aberto. A nota e o pedido têm de ser da mesma obra. Quantidade da nota acima do que falta no pedido não é recusada no banco; só a tela avisa.

| Função | Quem | O que faz |
|---|---|---|
| `nota_fiscal_gravar_com_pedido(p jsonb)` (`security invoker`) | quem grava nota na obra (valem as políticas de quem chama) | Com `acao = 'criar'`: confere pedido, obra, fornecedor homologado, emitente, tanque e destinatário; grava a nota por `nota_fiscal_gravar_arquivo` e cria a entrega a caminho, tudo na mesma transação. Usina, ligante e fornecedor da nota vêm do pedido, e o que vier no corpo é trocado. O corpo é o da `0274` mais `pedido_id`, e `nota` aceita `destinatario_cnpj`, `destinatario_nome` e `ensaios` (texto opcional). Com `acao = 'completar'`: não exige pedido nem cria entrega |
| `ligante_entrega_da_nota(pedido, nota)` (`security definer`) | gestor da usina, ou quem escreve em obra ligada a ela | Cria a entrega a caminho com a nota ligada e a previsão igual à quantidade da nota. Refaz papel, pedido, fornecedor e nota: quem chama não precisa ler a conta. Só aceita nota criada na mesma transação (`criado_em = now()`); nota gravada antes recebe `P0002` "Nota não encontrada.". Na prática, só `nota_fiscal_gravar_com_pedido` a chama com sucesso |
| `ligante_pedido_criar(...)` | como na `0249` | Passa a recusar fornecedor não homologado |
| `fn_ligante_recebimento_grava(...)` | interna, chamada pelas funções da chegada | A chegada mantém a nota da entrega (ver abaixo) |

- **Conferências da nota com pedido.** Pedido obrigatório ao criar, na mesma obra da nota, não encerrado e não recebido por completo. Fornecedor do pedido ativo e homologado. O CNPJ do emitente tem de ser o do fornecedor do pedido (só vale quando o cadastro do fornecedor tem CNPJ). Tanque da usina e do ligante do pedido. Nota ainda não ligada a outra entrega viva. Ao completar nota já ligada a uma entrega, o emitente do arquivo tem de ser o fornecedor dessa entrega.
- **Destinatário.** O banco só confere o destinatário quando o corpo traz `destinatario_cnpj`, e o exige quando `origem = 'xml'`. O CNPJ tem de estar em `tenant_cnpj_aceito` do cliente. Lista vazia recusa com frase que manda falar com o administrador. A nota à mão e o PDF só de imagem não trazem destinatário e passam sem essa conferência; o PDF com texto tem a exigência no aplicativo, porque o banco não distingue PDF com texto de PDF só de imagem. A razão social diferente do cadastro é só aviso na tela, com confirmação da pessoa, e não é conferida no banco.
- **Chegada que mantém a nota.** Antes (`0249`), a chegada com `p_nota_id` nulo desligava a nota da entrega. Agora vale `coalesce(p_nota_id, nota da entrega)`. Com nota ligada, o número e a série digitados têm de ser os da nota (`23514`); a série só é conferida quando a nota tem série. Sem nota ligada, nada muda. Entrega que já tem nota recusa `p_nota_id` de outra nota (`23503`); o mesmo id ou nulo passa. A série não digitada vira a série da nota. A anulação mantém a nota como estava.
- **SQLSTATE.** `22023` entrada inválida (corpo, ação, pedido ou obra faltando, pedido de outra obra, CNPJ do destinatário faltando no XML) · `P0002` pedido ou nota não encontrada, ou fora do alcance · `42501` sem papel, ou mudar a homologação sem ser administrador · `23503` nota, usina, ligante, fornecedor ou tanque que não são os do pedido · `23505` nota repetida ou já ligada a outra entrega · `23514` pedido encerrado ou recebido por completo, fornecedor sem homologação, emitente que não é o do fornecedor, destinatário fora da lista ou lista vazia, número ou série da chegada que não são os da nota.
- **Frases.** O aplicativo mostra a frase do banco só quando ela consta de uma lista exportada, conferida por teste contra a migration. Exemplos: "Este pedido está encerrado. Escolha outro pedido ou fale com o gestor."; "Este pedido já foi recebido por completo. Escolha outro pedido ou peça ao gestor um pedido novo."; "O fornecedor deste pedido não está homologado para ligante. Fale com o administrador da empresa."; "O CNPJ do emitente não é o do fornecedor do pedido."; "O CNPJ do destinatário não está na lista de CNPJ aceitos da empresa."; "A empresa ainda não tem CNPJ aceito como destinatário. Peça ao administrador para cadastrar em Minha empresa.". Erro fora da lista cai numa frase genérica escolhida pelo SQLSTATE.
- **Notas antigas.** As notas já gravadas sem pedido ficam como estão, sem entrega criada. A gravação direta em `nota_fiscal` e a função da `0274` continuam aceitando nota sem pedido para quem chama o banco sem o aplicativo. Essa nota não vira entrega por `ligante_entrega_da_nota` (recusada, pois a nota não nasceu na mesma transação) nem pela troca de nota numa entrega que já tem nota. Resta o caminho antigo da `0255`: a chegada de uma entrega SEM nota, com `p_nota_id`, liga a nota na chegada conferindo só usina, ligante e fornecedor (não confere destinatário nem emitente), e a chegada confirmada soma no saldo. Esse caminho segue como na `0255`.

Uso pelo aplicativo: a tela `/nfe/importar` e o formulário da nota à mão chamam só `nota_fiscal_gravar_com_pedido`. O fornecedor do emitente é achado só pelo CNPJ (fornecedor ativo e homologado, com ou sem máscara); o cadastro automático do fornecedor pelo emitente acabou, e emitente sem cadastro, sem homologação ou sem pedido em aberto bloqueia a linha com frase clara. Com mais de um pedido em aberto, a pessoa escolhe; com um só, ele vem escolhido. O administrador homologa o fornecedor na tela Fornecedores e mantém os CNPJ aceitos em Minha empresa. Se a criação da entrega falhar, a nota também não fica, e o aplicativo remove o arquivo enviado. O roteiro de tela é `e2e/casos/45-nota-pedido-homologado.spec.ts`.

**Ordem de publicação:** aplicar a `0275` antes do aplicativo novo; o aplicativo antigo segue funcionando nesse intervalo. **Desfazer:** recriar `fn_ligante_recebimento_grava` como na `0255` e `ligante_pedido_criar` como na `0249`; apagar `nota_fiscal_gravar_com_pedido`, `ligante_entrega_da_nota`, o gatilho e a função da semente, a tabela `tenant_cnpj_aceito`, o gatilho e a função da homologação; recriar `nota_fiscal_gravar_arquivo` como na `0274`; apagar as colunas novas.

Casos C1691 a C1700 na suíte de acesso (total 1511): homologação só do administrador; pedido só a fornecedor homologado; lista de CNPJ aceitos e seu isolamento; nota do operador cria a entrega a caminho; recusas com SQLSTATE e frase, sem deixar nota nem entrega; papéis e clientes; chegada que mantém a nota; nota repetida e completar; entrega da nota chamada direto; privilégio das funções novas.

## Suíte de acesso (RLS)

`db/tests/rls_isolation_test.sql` roda em transação e termina com `ROLLBACK`. Cada caso numerado (`C...`) simula uma identidade pelas variáveis `request.jwt.claims` e confere o que ela lê e escreve. O script termina com erro se houver qualquer falha. Resultado esperado hoje: `Todos os 1511 casos PASSaram.` (o número sobe a cada caso novo; `db/tests/README.md` guarda o atual)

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
