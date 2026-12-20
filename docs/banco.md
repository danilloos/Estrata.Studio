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

- A base é `0001_base.sql`. A primeira migration depois dela tem de ser a `0176` (já existe: `0176_ver_relatorios.sql`) e as seguintes seguem sem lacuna: `0177`, `0178`, `0179`, `0180`, `0181`, `0182`, `0183`, `0184`, `0185`, `0186`, `0187`, `0188`, `0189`, `0190`, `0191`, `0192`, `0193`, `0194`, `0195`, `0196`, `0197`, `0198`, `0199`, `0200`, `0201`, `0202`, `0203` e `0204` (já existem: `0203_cadastro_eixo.sql`, `0204_aplicacao_reabrir_e_cadastro_do_gestor.sql`, `0177_projeto_nome_unico.sql`, `0178_ensaio_ver_relatorios.sql`, `0179_auditoria_leitura.sql`, `0180_lote_fp_tabela_propria.sql`, `0181_evento_acesso.sql`, `0182_ficha_decisao.sql`, `0183_ficha_exclusao_so_admin.sql`, `0184_restaurar_versao_localizacao.sql`, `0185_auditoria_vinculo_com_cliente.sql`, `0186_evento_acesso_bloqueio_convite.sql`, `0187_registrar_aplicacao_apontador_fiscal.sql`, `0188_espera_crescente_login.sql`, `0189_foto_aplicacao_autor.sql`, `0190_vinculo_projeto_atomico.sql`, `0191_administrador_atomico.sql`, `0192_limpeza_diaria_protecao_acesso.sql`, `0193_evento_acesso_so_aplicativo.sql`, `0194_ultimo_administrador_ativo.sql`, `0195_ultimo_administrador_regra_unica.sql`, `0196_bloqueio_exige_motivo.sql`, `0197_vw_aplicacao_lote.sql`, `0198_obra_contrato.sql`, `0199_envio_unico_aplicacao.sql`, `0200_aplicacao_aberta_de_outro_dia.sql`, `0201_faixas_numeradas.sql`, `0202_aplicacao_faixas.sql`, `0205_cadastro_greide.sql`, `0206_perfil_rodovia_greide_calculado.sql`, `0207_perfil_topografia.sql`, `0208_perfil_recarga_marco_incluido_apagado.sql`, `0209_perfil_pontos_marco_por_indice.sql`, `0210_eixo_proposta.sql`, `0211_eixo_virada_preparo.sql`, `0212_eixo_virada.sql`, `0213_eixo_encerrado_km_snv.sql`). A próxima a criar é a `0214`.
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

1. Crie `db/migrations/0213_<assunto>.sql` (a seguinte é `0214`, e assim por diante). Número sequencial, sem pular, sem editar migration já aplicada, nunca na faixa `0002`–`0175`.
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
- `cadastro_topografia_conferir(projeto_id, eixo_id, pontos jsonb, fuso int, hemisferio text, limite_m numeric default 30) returns table (indice, km_conc, km_snv, trecho_snv, distancia_m, aceito, motivo)`: só leitura, uma linha por ponto de entrada (`indice` conta a partir de 1).
- `cadastro_topografia_gravar(projeto_id, eixo_id, pontos jsonb, fuso int, hemisferio text, justificativa text, fonte_ref text, datum_vertical text, dt_levantamento date, limite_m numeric default 30) returns jsonb`: troca todas as linhas `fonte = 'topografia'` do eixo; nunca toca `malha_cota`. Devolve `total`, `aceitos`, `gravados` (linhas), `recusados`, `mediados`, `pontos_em_media`, `substituidos`, `recusados_lista` (até 1000) e `recusados_lista_cortada`.
- `pontos` é `[{"n": norte_m, "e": leste_m, "cota": cota_m}]` em UTM SIRGAS 2000 (hemisfério `S` ou `N`; fuso 18 a 25 no sul e 18 a 22 no norte); a conversão é do banco. O km sai da coordenada, só na rodovia e UF do eixo (aresta marco a marco de até 0,2 km, como `sondagem_km_por_ponto`, mas sem escolher outra rodovia no cruzamento).
- Ponto a mais de `limite_m` do eixo, fora da malha ou sem km SNV sai da carga e é listado; não derruba o lote. Dado malformado (item que não é objeto, campo ausente, coordenada fora da faixa UTM, cota fora de `numeric(8,3)`) derruba o lote inteiro: `23514` com a lista no `detail` (JSON). Lote sem nenhum ponto aceito também é recusado (`23514`).
- Pontos aceitos no mesmo trecho e km SNV (km a 3 casas) viram UMA linha: média das cotas e coordenada do ponto mais próximo do eixo.
- Só administrador do cliente (`42501`), eixo da concessão informada e da concessão do usuário (`42501`), eixo `PS`, `PC` ou `PD` (`23514`), justificativa de 5 a 500 caracteres (`22023`, `22001`), referência do arquivo obrigatória (até 200 caracteres). A gravação escreve em `auditoria` (`entidade_tipo = 'eixo_perfil'`) um resumo, com o hash dos pontos; nunca os pontos.
- **Recálculo.** `fn_perfil_carregar_eixo` chama `fn_topografia_recalcular` no fim: refaz trecho e km SNV de cada ponto pela coordenada guardada. Ponto que passa do limite, sai da malha ou fica sem km SNV não é apagado: fica com o km antigo e `desatualizado = true`. Mudança só na posição do marco (`geom`) dispara o recálculo pelo gatilho `trg_malha_marco_topografia_upd`; o perfil das cotas dos marcos não é recarregado por isso. Duas linhas que passam a cair no mesmo km viram uma (média simples das cotas das linhas).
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

## Suíte de acesso (RLS)

`db/tests/rls_isolation_test.sql` roda em transação e termina com `ROLLBACK`. Cada caso numerado (`C...`) simula uma identidade pelas variáveis `request.jwt.claims` e confere o que ela lê e escreve. O script termina com erro se houver qualquer falha. Resultado esperado hoje: `Todos os 1019 casos PASSaram.`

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
