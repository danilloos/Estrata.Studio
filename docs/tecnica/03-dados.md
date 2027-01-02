# Dados do PaviTrack.Studio

Este documento descreve como o banco do PaviTrack.Studio se organiza. Ele lista as tabelas, as ligações entre elas e as funções que o aplicativo chama.

Os números vêm de uma leitura de `db/migrations/*.sql` na ordem dos arquivos. A última definição de cada tabela vale. Nenhuma tabela foi apagada nem renomeada depois de criada. Não houve acesso a um banco em execução.

## Hierarquia: cliente, concessão e obra

O banco usa três níveis. O cliente é a tabela `tenant`. A concessão é a tabela `projeto`. A obra é a tabela `obra`. O texto resumido está em [Arquitetura](../arquitetura.md).

- O cliente (`tenant`) agrupa os usuários (`app_user`) e as concessões.
- A concessão (`projeto`) agrupa lotes de concessão (`lote_concessao`), trechos homogêneos (`trecho_homogeneo`) e obras.
- A obra (`obra`) pode apontar para um lote de concessão e para um trecho homogêneo. As duas ligações levam também o código da concessão.
- A obra pode apontar para outra obra de origem (`obra_origem_id`).
- O papel do usuário vale por concessão. Ele fica em `projeto_membership.role`, do tipo `user_role`.
- O tipo `user_role` tem os valores owner, admin, gestor, operador, leitor, fiscal_usina e apontador. A migration 0226 acrescentou `laboratorio`. A 0262 juntou `owner` ao `admin`: o valor continua no tipo, mas a restrição `projeto_membership_sem_owner` o recusa.
- O administrador da plataforma é uma linha em `platform_admin`. Ele não pertence a um cliente.

Fonte: `db/migrations/0001_base.sql` (tabelas e tipo `user_role`) e `db/migrations/0226_papel_laboratorio.sql`.

Quase toda tabela de negócio tem a coluna `tenant_id`. Só 23 das 176 tabelas não têm. São tabelas globais, de plataforma ou de controle interno. Exemplos: `tenant`, `platform_admin`, `projeto_membership`, `ligante`, `material_petreo_padrao`. As 176 tabelas têm segurança por linha ligada (`enable row level security`).

## Esquemas e extensões

| Esquema | Quem cria | Para que serve |
|---|---|---|
| `public` | `0001_base.sql` e as migrations seguintes | Tabelas, views e funções do aplicativo |
| `auth`, `storage`, `extensions` | `db/bootstrap/00_plataforma_shim.sql` | Imita o chão da plataforma onde o provedor não o dá |
| `neon_auth` | O provedor de login | Contas de login. As funções das migrations 0194, 0195 e 0230 leem este esquema |
| `supabase_migrations` | `db/tools/migrate.sh` | Registro das migrations já aplicadas |

| Extensão | Esquema | Onde nasce |
|---|---|---|
| `pgcrypto`, `uuid-ossp` | `extensions` | `db/bootstrap/00_plataforma_shim.sql` |
| `postgis`, `postgis_raster` | `public` | `db/bootstrap/00_plataforma_shim.sql` |
| `btree_gist`, `pg_trgm` | `extensions` | `db/migrations/0001_base.sql` |

A migration `db/migrations/0215_superficie_terreno.sql` também executa `create extension if not exists postgis_raster`.

## Mapas por assunto

Cada diagrama mostra poucas tabelas (no máximo 12). As setas saem da tabela referenciada e chegam à tabela que tem a chave estrangeira. O script de conferência confirmou cada seta contra as chaves estrangeiras das migrations.

### Acesso e clientes

```mermaid
erDiagram
    tenant ||--o{ app_user : "tem"
    tenant ||--o{ projeto : "tem"
    tenant ||--o{ empreiteira : "tem"
    app_user ||--o{ projeto_membership : "recebe"
    projeto ||--o{ projeto_membership : "concede"
    app_user ||--o{ platform_admin : "vira"
    projeto ||--o{ lote_concessao : "divide em"
    projeto ||--o{ trecho_homogeneo : "divide em"
    projeto ||--o{ obra : "reúne"
    lote_concessao ||--o{ trecho_homogeneo : "contém"
    lote_concessao ||--o{ obra : "contém"
    trecho_homogeneo ||--o{ obra : "contém"
    obra ||--o{ obra : "origina"
    empreiteira ||--o{ obra_empreiteira : "executa"
    obra ||--o{ obra_empreiteira : "contrata"
```

A tabela `spot_check_acesso` guarda o acesso pontual por usuário. Ela não entra no desenho.

### Usina, lote, carga, descarga e aplicação

```mermaid
erDiagram
    nota_fiscal ||--o{ lote_usinagem : "abastece"
    usina ||--o{ lote_usinagem : "produz"
    obra ||--o{ lote_usinagem : "recebe"
    usina ||--o{ usina_obra : "atende"
    obra ||--o{ usina_obra : "usa"
    lote_usinagem ||--o{ saida_carga : "gera"
    caminhao ||--o{ saida_carga : "transporta"
    saida_carga ||--o{ descarga_carga : "chega em"
    aplicacao_cbuq ||--o{ descarga_carga : "consome"
    lote_usinagem ||--o{ aplicacao_cbuq : "aplica"
    trecho ||--o{ aplicacao_cbuq : "recebe"
    obra ||--o{ trecho : "tem"
```

### Fichas de ensaio, laboratório e equipamentos

```mermaid
erDiagram
    obra ||--o{ ficha_en_saio : "tem"
    ficha_en_saio ||--o{ ficha_en_saio_versao : "guarda"
    laboratorio ||--o{ obra_laboratorio : "atende"
    obra ||--o{ obra_laboratorio : "usa"
    ficha_en_saio ||--o{ ficha_equipamento : "usa"
    equipamento ||--o{ ficha_equipamento : "entra em"
    ensaio ||--o{ ensaio_equipamento : "usa"
    equipamento ||--o{ ensaio_equipamento : "entra em"
    obra ||--o{ ensaio : "tem"
```

A tabela de fichas tem o nome `ficha_en_saio`, com essa grafia, no banco e no código. A tabela `projeto_dosagem` fica no assunto de usina. Ela não tem seta neste desenho.

### Jazida, sondagem e testemunho

```mermaid
erDiagram
    jazida ||--o{ ponto_coleta : "recebe"
    ponto_coleta ||--o{ ponto_coleta_camada : "tem"
    projeto ||--o{ sondagem : "reúne"
    sondagem ||--o{ sondagem_camada : "atravessa"
    sondagem ||--o{ testemunho_dado : "registra"
    testemunho_remessa ||--o{ testemunho_remessa_item : "leva"
    sondagem ||--o{ testemunho_remessa_item : "sai em"
    testemunho_remessa ||--o{ testemunho_recebimento : "chega por"
    sondagem ||--o{ testemunho_recebimento : "chega por"
```

A tabela `jazida` pertence ao cliente. Ela não tem chave estrangeira para `projeto` nem para `sondagem`. Ela aponta para `fornecedor` (coluna `proprietario_id`). A tabela `sondagem` tem muitas tabelas filhas (`sondagem_spt`, `sondagem_dcp`, `sondagem_na`, `sondagem_lavagem`, `sondagem_manobra`, `sondagem_anexo`), que o desenho omite.

### Ligante

```mermaid
erDiagram
    usina ||--o{ ligante_conta : "abre"
    ligante ||--o{ ligante_conta : "define"
    ligante_conta ||--o{ ligante_pedido : "tem"
    ligante_pedido ||--o{ ligante_entrega : "prevê"
    ligante_conta ||--o{ ligante_entrega : "recebe"
    nota_fiscal ||--o{ ligante_entrega : "documenta"
    ligante_entrega ||--o{ ligante_recebimento : "vira"
    tanque_ligante ||--o{ ligante_recebimento : "guarda"
    ligante_conta ||--o{ ligante_medicao : "mede"
    ligante_conta ||--o{ ligante_saida_direta : "baixa"
    usina ||--o{ tanque_ligante : "tem"
    tenant ||--o{ tenant_cnpj_aceito : "aceita"
```

A tabela `ligante_entrega` aponta para `nota_fiscal`. As tabelas `ligante_pedido` e `ligante_entrega` também apontam para `fornecedor`. O desenho omite essa ligação.

A nota fiscal nova só grava ligada a um pedido em aberto de fornecedor homologado (`fornecedor.homologado_ligante`), e a gravação já cria a entrega a caminho desse pedido, com a nota ligada (função `nota_fiscal_gravar_com_pedido`). A chegada confirmada mantém essa nota. A tabela `tenant_cnpj_aceito` guarda os CNPJ que a nota pode trazer como destinatário. Notas gravadas antes continuam sem entrega.

### Não conformidade e tarefas

```mermaid
erDiagram
    tarefa ||--o{ tarefa_nc : "qualifica"
    tarefa ||--o{ tarefa_atribuicao : "atribui"
    tarefa ||--o{ tarefa_comentario : "recebe"
    tarefa ||--o{ tarefa_subtarefa : "divide em"
    tarefa ||--o{ tarefa_ficha : "liga"
    ficha_en_saio ||--o{ tarefa_ficha : "liga"
    tarefa ||--o{ nc_contestacao : "sofre"
    tarefa ||--o{ nc_cancelamento_pedido : "sofre"
    tarefa ||--o{ tarefa_nc_retorno : "volta por"
```

A não conformidade é uma tarefa com dados extras em `tarefa_nc`. As tabelas `tarefa_nc`, `nc_contestacao` e `nc_cancelamento_pedido` ligam-se à tarefa por chave composta (`tarefa_id`, `tenant_id`, `obra_id`).

## Dicionário de tabelas

O dicionário lista as 176 tabelas de `public` que existem no fim da sequência. A coluna Migration traz o número do arquivo que criou a tabela. O texto "Para que serve" vem dos nomes de coluna e dos comentários das migrations.

> **Revisão do responsável:** confirmar o texto "Para que serve" das tabelas de cadastro rodoviário (`eixo*`, `malha*`, `superficie*`), porque a regra de negócio não consta em comentário do banco.

| Tabela | Assunto | Para que serve | Migration |
|---|---|---|---|
| `aceite_termos` | Acesso e plataforma | Aceite dos termos de uso e da política pelo usuário, com versão e data. | 0001 |
| `anexo` | Acesso e plataforma | Arquivo ligado a qualquer registro (tipo e id da entidade, chave no armazenamento). | 0001 |
| `app_user` | Acesso e plataforma | Usuário do sistema, com nome, e-mail e marca de administrador do cliente. | 0001 |
| `auditoria` | Acesso e plataforma | Registro de quem mudou o quê, com estado antes e depois. | 0001 |
| `conta_cancelada` | Acesso e plataforma | Conta cancelada, guardada por hash do e-mail para restauração. | 0001 |
| `espera_login` | Acesso e plataforma | Contagem de falhas de login por conta e lugar. | 0188 |
| `espera_login_balde` | Acesso e plataforma | Tentativas de login recentes, usadas no limite por conta. | 0188 |
| `espera_login_conta` | Acesso e plataforma | Estado de espera de login por conta. | 0188 |
| `espera_login_lugar` | Acesso e plataforma | Lugares de onde a conta já entrou com sucesso. | 0188 |
| `foto_original_purga` | Acesso e plataforma | Fila de fotos originais a apagar do armazenamento. | 0001 |
| `limite_tentativa` | Acesso e plataforma | Contador de tentativas por chave, com janela de tempo. | 0001 |
| `limpeza_controle` | Acesso e plataforma | Controle da última execução de rotinas automáticas. | 0192 |
| `platform_admin` | Acesso e plataforma | Administrador da plataforma, com o cliente assumido. | 0001 |
| `platform_assuncao` | Acesso e plataforma | Registro de cada vez que um administrador assume um cliente. | 0001 |
| `projeto_membership` | Acesso e plataforma | Papel de um usuário numa concessão. | 0001 |
| `sp_credencial` | Acesso e plataforma | Credencial cifrada de SharePoint do cliente. | 0001 |
| `spot_check_acesso` | Acesso e plataforma | Concessão e revogação de acesso pontual a ensaio, nota ou lote. | 0001 |
| `tenant` | Acesso e plataforma | Cliente, com nome, CNPJ, situação e identidade visual. | 0001 |
| `tenant_cnpj_aceito` | Acesso e plataforma | CNPJ e razão social que a empresa aceita como destinatário da nota fiscal de ligante. O administrador do cliente mantém a lista. | 0275 |
| `tenant_politica_privacidade` | Acesso e plataforma | Política de privacidade do cliente, por versão. | 0001 |
| `usuario_empresa` | Acesso e plataforma | Liga uma pessoa a uma empreiteira ou usina (uma só por pessoa). Quem tem o vínculo lê os contratos da empresa, com preço, e não grava. | 0270 |
| `campanha_pavimento` | Concessão, obra e cadastro rodoviário | Campanha de monitoração do pavimento de uma concessão, com executora e período. Não se apaga depois de ter carga. | 0268 |
| `carga_pavimento` | Concessão, obra e cadastro rodoviário | Arquivo de leituras importado para uma campanha, com hash e referência de km. Cancelada com motivo, fica guardada. | 0268 |
| `dispositivo` | Concessão, obra e cadastro rodoviário | Dispositivo viário (por exemplo entroncamento) usado como referência de eixos. | 0203 |
| `eixo` | Concessão, obra e cadastro rodoviário | Eixo de uma rodovia com código, sentido e amarração. | 0203 |
| `eixo_greide_piv` | Concessão, obra e cadastro rodoviário | Ponto de interseção vertical do greide de um eixo. | 0205 |
| `eixo_historico` | Concessão, obra e cadastro rodoviário | Versão encerrada de um eixo, com a vigência. | 0211 |
| `eixo_perfil` | Concessão, obra e cadastro rodoviário | Cota do terreno por quilômetro de um eixo. | 0205 |
| `eixo_proposta` | Concessão, obra e cadastro rodoviário | Eixo proposto, antes de entrar no cadastro oficial. | 0210 |
| `eixo_retorno` | Concessão, obra e cadastro rodoviário | Retorno rodoviário (rodovia, quilômetros e limite em metros). | 0213 |
| `eixo_snv` | Concessão, obra e cadastro rodoviário | Trecho do eixo ligado ao SNV, com quilômetro de concessão. | 0203 |
| `eixo_virada` | Concessão, obra e cadastro rodoviário | Virada de versão do cadastro de eixos. | 0212 |
| `eixo_virada_revisao` | Concessão, obra e cadastro rodoviário | Item a revisar depois de uma virada de eixos. | 0212 |
| `etapa_obra` | Concessão, obra e cadastro rodoviário | Etapa configurável da obra, com ordem. | 0001 |
| `km_referencia` | Concessão, obra e cadastro rodoviário | Correspondência entre km SNV e km PER por trecho, com o traçado. Cópia de `eixo_snv`; só a função `km_referencia_copiar` grava. | 0267 |
| `leitura_pavimento` | Concessão, obra e cadastro rodoviário | Uma leitura de monitoração do pavimento por linha do arquivo, com o km escrito, o km SNV, o km PER e a coordenada. | 0268 |
| `limite_pavimento` | Concessão, obra e cadastro rodoviário | Limite de um parâmetro de monitoração por pista e base do segmento, com vigência e fonte. | 0268 |
| `lote_concessao` | Concessão, obra e cadastro rodoviário | Lote de uma concessão, com código. | 0001 |
| `lote_faixa` | Concessão, obra e cadastro rodoviário | Faixa de quilômetros de um lote de concessão. | 0001 |
| `malha_cota` | Concessão, obra e cadastro rodoviário | Cota de um marco da malha. | 0001 |
| `malha_marco` | Concessão, obra e cadastro rodoviário | Marco quilométrico da malha, com geometria. | 0001 |
| `malha_marco_historico` | Concessão, obra e cadastro rodoviário | Versão encerrada de um marco da malha. | 0211 |
| `malha_marco_proposta` | Concessão, obra e cadastro rodoviário | Marco proposto para uma versão nova da malha. | 0210 |
| `obra` | Concessão, obra e cadastro rodoviário | Obra de uma concessão, com local e situação. | 0001 |
| `obra_arte` | Concessão, obra e cadastro rodoviário | Obra de arte especial (por exemplo ponte), com quilômetros. | 0213 |
| `obra_faixa` | Concessão, obra e cadastro rodoviário | Faixa de quilômetros de uma obra, com linha. | 0001 |
| `obra_nome_backup_t210` | Concessão, obra e cadastro rodoviário | Cópia dos nomes de obra antes de uma migration de renomeação. | 0001 |
| `obra_nome_backup_t211` | Concessão, obra e cadastro rodoviário | Cópia dos nomes de obra antes de uma segunda renomeação. | 0001 |
| `obra_nome_backup_t282` | Concessão, obra e cadastro rodoviário | Cópia dos nomes de obra antes de uma terceira renomeação. | 0001 |
| `pavimento_camada` | Concessão, obra e cadastro rodoviário | Camada de um dimensionamento de pavimento, com espessura. | 0001 |
| `pavimento_camada_tipo` | Concessão, obra e cadastro rodoviário | Catálogo de tipos de camada de pavimento. | 0001 |
| `pavimento_dimensionamento` | Concessão, obra e cadastro rodoviário | Dimensionamento de pavimento de um trecho, com número N. | 0001 |
| `projeto` | Concessão, obra e cadastro rodoviário | Concessão (tabela projeto), filha do cliente. | 0001 |
| `rota_transporte` | Concessão, obra e cadastro rodoviário | Rota entre dois pontos, com distância e duração. | 0001 |
| `segmento` | Concessão, obra e cadastro rodoviário | Segmento de um trecho, com tipo de pista. | 0001 |
| `superficie` | Concessão, obra e cadastro rodoviário | Superfície de terreno carregada, com sistema de coordenadas. | 0215 |
| `superficie_arquivo` | Concessão, obra e cadastro rodoviário | Arquivo de pontos de uma superfície, com hash e tamanho. | 0215 |
| `superficie_bloco` | Concessão, obra e cadastro rodoviário | Bloco de pontos de uma superfície. | 0215 |
| `superficie_ladrilho` | Concessão, obra e cadastro rodoviário | Ladrilho raster gerado de uma superfície. | 0215 |
| `superficie_limite` | Concessão, obra e cadastro rodoviário | Limites de pontos por arquivo e por cliente. | 0216 |
| `tipo_obra_cliente` | Concessão, obra e cadastro rodoviário | Tipo de obra configurado pelo cliente. | 0001 |
| `trecho` | Concessão, obra e cadastro rodoviário | Trecho de rodovia de uma obra, com quilômetros e geometria. | 0001 |
| `trecho_homogeneo` | Concessão, obra e cadastro rodoviário | Trecho homogêneo de um lote de concessão. | 0001 |
| `trecho_homogeneo_faixa` | Concessão, obra e cadastro rodoviário | Faixa de quilômetros de um trecho homogêneo. | 0001 |
| `aplicacao_cbuq` | Usina, lote, carga, descarga e aplicação | Aplicação de massa asfáltica num trecho, ligada ao lote e à usina. | 0001 |
| `aplicacao_pendente` | Usina, lote, carga, descarga e aplicação | Aplicação enviada pela fila sem internet que espera conferência. | 0204 |
| `caminhao` | Usina, lote, carga, descarga e aplicação | Caminhão da empreiteira, com placa e capacidade. | 0001 |
| `caminhao_foto` | Usina, lote, carga, descarga e aplicação | Foto do caminhão por ângulo. | 0001 |
| `caminhao_motorista` | Usina, lote, carga, descarga e aplicação | Motorista cadastrado de um caminhão. | 0001 |
| `densidade_obra` | Usina, lote, carga, descarga e aplicação | Densidade medida na obra por material e estado, com data e método. Cancelada, fica guardada com o motivo. | 0265 |
| `densidade_referencia` | Usina, lote, carga, descarga e aplicação | Densidade média da literatura por material e estado, com a fonte. Só migration grava. | 0265 |
| `contrato` | Usina, lote, carga, descarga e aplicação | Contrato de uma concessão com uma empreiteira ou usina, com número, vigência, data-base e encerramento com motivo. | 0270 |
| `contrato_servico` | Usina, lote, carga, descarga e aplicação | Serviço do contrato, com código, unidade e quantidade. O mesmo código repete com aditivo. | 0270 |
| `contrato_servico_preco` | Usina, lote, carga, descarga e aplicação | Preço de um serviço numa data-base. Só entra linha nova: o histórico não se altera nem se apaga. | 0270 |
| `descarga_carga` | Usina, lote, carga, descarga e aplicação | Descarga de uma carga na frente de serviço, ligada à saída e à aplicação. | 0001 |
| `empreiteira` | Usina, lote, carga, descarga e aplicação | Empresa executora, com CNPJ e contato. | 0001 |
| `estoque_pilha` | Usina, lote, carga, descarga e aplicação | Pilha de estoque de material, com local e tipo. | 0001 |
| `fresagem_registro` | Usina, lote, carga, descarga e aplicação | Registro de fresagem num trecho, em peso, volume solto ou volume cortado, com o equipamento. | 0001 |
| `lancamento_atrasado` | Usina, lote, carga, descarga e aplicação | Marca do registro feito no aparelho antes de a obra parar e recebido depois, com os três momentos. | 0263 |
| `levantamento_rap` | Usina, lote, carga, descarga e aplicação | Levantamento de volume de uma pilha de material fresado. | 0001 |
| `lote_usinagem` | Usina, lote, carga, descarga e aplicação | Lote de usinagem, com dosagem, quantidade e temperaturas. | 0001 |
| `lote_usinagem_fp` | Usina, lote, carga, descarga e aplicação | Fator de pagamento (FP) calculado de um lote. | 0180 |
| `material_petreo_padrao` | Usina, lote, carga, descarga e aplicação | Catálogo de materiais pétreos com densidades. | 0001 |
| `obra_empreiteira` | Usina, lote, carga, descarga e aplicação | Vínculo entre obra e empreiteira, com contrato. | 0001 |
| `periodo_medicao` | Usina, lote, carga, descarga e aplicação | Período mensal de medição de uma empreiteira. | 0001 |
| `producao_etapa` | Usina, lote, carga, descarga e aplicação | Produção medida por etapa de serviço num período. | 0001 |
| `projeto_dosagem` | Usina, lote, carga, descarga e aplicação | Projeto de dosagem de mistura, com faixa e teores alvo. | 0001 |
| `projeto_dosagem_componente` | Usina, lote, carga, descarga e aplicação | Componente (ligante ou material pétreo) de uma dosagem. | 0001 |
| `projeto_dosagem_curva` | Usina, lote, carga, descarga e aplicação | Ponto da curva granulométrica de uma dosagem. | 0001 |
| `rap_ajuste_estoque` | Usina, lote, carga, descarga e aplicação | Ajuste manual do estoque de material fresado de uma usina. | 0001 |
| `saida_carga` | Usina, lote, carga, descarga e aplicação | Saída de carga da usina, ligada ao lote e ao caminhão. | 0001 |
| `saida_carga_motorista` | Usina, lote, carga, descarga e aplicação | Motorista de uma saída de carga. | 0001 |
| `transferencia_rap` | Usina, lote, carga, descarga e aplicação | Transferência de material fresado de uma pilha para uma usina. | 0001 |
| `usina` | Usina, lote, carga, descarga e aplicação | Usina de asfalto, com local e CNPJ. | 0001 |
| `usina_obra` | Usina, lote, carga, descarga e aplicação | Vínculo entre usina e obra. | 0001 |
| `concreto_cilindro` | Fichas, laboratório e equipamentos | Cilindro de uma moldagem de concreto, com idade e data prevista de rompimento. | 0234 |
| `concreto_contador` | Fichas, laboratório e equipamentos | Último número de moldagem de concreto por concessão. | 0234 |
| `concreto_moldagem` | Fichas, laboratório e equipamentos | Moldagem de concreto na obra, com código gerado pelo banco. | 0234 |
| `concreto_moldagem_historico` | Fichas, laboratório e equipamentos | Histórico de mudanças de uma moldagem de concreto. | 0235 |
| `corpo_prova` | Fichas, laboratório e equipamentos | Corpo de prova extraído de uma aplicação, com densidade e resultado. | 0001 |
| `ensaio` | Fichas, laboratório e equipamentos | Ensaio registrado sobre um lote ou outra referência, com resultado e parecer. | 0001 |
| `ensaio_campo` | Fichas, laboratório e equipamentos | Ensaio de campo de uma aplicação. | 0001 |
| `ensaio_equipamento` | Fichas, laboratório e equipamentos | Equipamento usado num ensaio. | 0001 |
| `equipamento` | Fichas, laboratório e equipamentos | Equipamento de laboratório ou campo, com certificado e validade de calibração. | 0001 |
| `equipamento_tipo_ensaio` | Fichas, laboratório e equipamentos | Tipos de ensaio que um equipamento atende. | 0001 |
| `estudo_concreto` | Fichas, laboratório e equipamentos | Estudo de concreto com metas de resistência e consumo. | 0001 |
| `estudo_solo` | Fichas, laboratório e equipamentos | Estudo de solo com metas de ISC, umidade e densidade. | 0001 |
| `fe_habilitada` | Fichas, laboratório e equipamentos | Ficha de ensaio habilitada ou não para o cliente. | 0001 |
| `ficha_decisao` | Fichas, laboratório e equipamentos | Decisão de mudança de situação de uma ficha, com justificativa. | 0182 |
| `ficha_emissao` | Fichas, laboratório e equipamentos | Emissão de uma ficha (quem emitiu, versão, data). | 0228 |
| `ficha_en_saio` | Fichas, laboratório e equipamentos | Ficha de ensaio com os dados e o resultado calculado. | 0001 |
| `ficha_en_saio_versao` | Fichas, laboratório e equipamentos | Versão guardada de uma ficha de ensaio. | 0001 |
| `ficha_equipamento` | Fichas, laboratório e equipamentos | Equipamento ligado a uma ficha. | 0001 |
| `gate_regra` | Fichas, laboratório e equipamentos | Regra de portão por código, com exigência de gestor e justificativa. | 0001 |
| `laboratorio` | Fichas, laboratório e equipamentos | Laboratório, próprio ou de terceiro, com CNPJ e contato. | 0001 |
| `laboratorio_tipo_ensaio` | Fichas, laboratório e equipamentos | Tipos de ensaio que um laboratório faz. | 0001 |
| `limite_aceite` | Fichas, laboratório e equipamentos | Limites de aceite por tipo de ensaio. | 0001 |
| `limite_campo_regra` | Fichas, laboratório e equipamentos | Regra de direção do limite por campo de ensaio. | 0001 |
| `obra_laboratorio` | Fichas, laboratório e equipamentos | Vínculo entre obra e laboratório. | 0001 |
| `plano_controle_tecnologico` | Fichas, laboratório e equipamentos | Plano de controle: quantidade e frequência por ficha de ensaio. | 0001 |
| `plano_qualidade_meta` | Fichas, laboratório e equipamentos | Meta mensal de fichas por tipo. | 0001 |
| `recalculo_job` | Fichas, laboratório e equipamentos | Tarefa de recálculo em lote, com situação e contagens. | 0001 |
| `amostra` | Jazida, sondagem e testemunho | Amostra de material coletada numa camada de ponto de coleta, com lacre e destino. | 0001 |
| `amostra_campo` | Fichas, laboratório e equipamentos | Amostra colhida no campo ou na usina para ensaio, com código, destino e ensaios pedidos. | 0254 |
| `amostra_envio` | Fichas, laboratório e equipamentos | Guia que leva amostras da obra ao laboratório. | 0254 |
| `amostra_recebimento` | Fichas, laboratório e equipamentos | Chegada da amostra ao laboratório, com foto e decisão do gestor. | 0254 |
| `jazida` | Jazida, sondagem e testemunho | Jazida cadastrada, com local e tipo. | 0001 |
| `jazida_analise` | Jazida, sondagem e testemunho | Análise técnica de uma jazida, por revisão. | 0001 |
| `jazida_etapa` | Jazida, sondagem e testemunho | Etapa de estudo de uma jazida, por revisão. | 0001 |
| `jazida_evidencia` | Jazida, sondagem e testemunho | Evidência de um item de estudo da jazida. | 0001 |
| `jazida_malha` | Jazida, sondagem e testemunho | Malha de investigação de uma jazida, com raio. | 0001 |
| `jazida_nc` | Jazida, sondagem e testemunho | Não conformidade apontada numa jazida. | 0001 |
| `ponto_coleta` | Jazida, sondagem e testemunho | Ponto de coleta de campo numa jazida, com coordenadas. | 0001 |
| `ponto_coleta_camada` | Jazida, sondagem e testemunho | Camada de um ponto de coleta, com cotas e descrição. | 0001 |
| `ponto_coleta_foto` | Jazida, sondagem e testemunho | Foto de um ponto de coleta. | 0001 |
| `sondagem` | Jazida, sondagem e testemunho | Sondagem (inclui testemunho), com código, tipo e situação. | 0001 |
| `sondagem_anexo` | Jazida, sondagem e testemunho | Arquivo anexado a uma sondagem. | 0001 |
| `sondagem_camada` | Jazida, sondagem e testemunho | Camada atravessada por uma sondagem, com profundidade e descrição. | 0001 |
| `sondagem_dcp` | Jazida, sondagem e testemunho | Leitura de penetrômetro dinâmico por profundidade. | 0001 |
| `sondagem_lavagem` | Jazida, sondagem e testemunho | Leitura de avanço por lavagem numa sondagem. | 0001 |
| `sondagem_manobra` | Jazida, sondagem e testemunho | Manobra de rotativa, com recuperação e RQD. | 0001 |
| `sondagem_na` | Jazida, sondagem e testemunho | Leitura de nível d'água numa sondagem. | 0001 |
| `sondagem_spt` | Jazida, sondagem e testemunho | Leitura de SPT por profundidade, com golpes e NSPT. | 0001 |
| `sondagem_unidade` | Jazida, sondagem e testemunho | Catálogo de unidades geotécnicas, com cor e hachura. | 0001 |
| `testemunho_codigo_reserva` | Jazida, sondagem e testemunho | Código de testemunho reservado, com uso e anulação. | 0231 |
| `testemunho_contador` | Jazida, sondagem e testemunho | Último número de testemunho por concessão. | 0225 |
| `testemunho_dado` | Jazida, sondagem e testemunho | Dados de extração do testemunho e tapamento do furo. | 0225 |
| `testemunho_evento` | Jazida, sondagem e testemunho | Evento do ciclo de vida de um testemunho. | 0246 |
| `testemunho_reabertura` | Jazida, sondagem e testemunho | Reabertura de um testemunho, com os dados antigos. | 0232 |
| `testemunho_recebimento` | Jazida, sondagem e testemunho | Recebimento de um testemunho no laboratório. | 0245 |
| `testemunho_remessa` | Jazida, sondagem e testemunho | Remessa de peças de testemunho ao laboratório. | 0225 |
| `testemunho_remessa_item` | Jazida, sondagem e testemunho | Peça de uma remessa, com caixa. | 0225 |
| `testemunho_remessa_retirada` | Jazida, sondagem e testemunho | Retirada de peças de uma remessa. | 0244 |
| `fornecedor` | Ligante e notas fiscais | Fornecedor de ligante, com CNPJ e dados cadastrais. Desde a 0275 traz `homologado_ligante` (padrão verdadeiro): só o administrador do cliente muda a marca, e só fornecedor homologado recebe pedido e nota de ligante ou emulsão. | 0001 |
| `ligante` | Ligante e notas fiscais | Catálogo de ligantes (código, nome, categoria). | 0001 |
| `ligante_ajuste_estoque` | Ligante e notas fiscais | Ajuste manual do estoque de ligante de uma usina. | 0001 |
| `ligante_conta` | Ligante e notas fiscais | Conta-corrente de ligante de uma usina, com mínimo. | 0249 |
| `ligante_entrega` | Ligante e notas fiscais | Entrega prevista de ligante, ligada a pedido e nota fiscal. | 0249 |
| `ligante_medicao` | Ligante e notas fiscais | Medição do estoque de ligante contra o saldo teórico. | 0249 |
| `ligante_pedido` | Ligante e notas fiscais | Pedido de ligante a um fornecedor, com número e quantidade. | 0249 |
| `ligante_recebimento` | Ligante e notas fiscais | Recebimento de ligante, com peso, nota e tanque. | 0249 |
| `ligante_saida_direta` | Ligante e notas fiscais | Saída direta de emulsão da usina para a pista, sem virar massa. | 0250 |
| `local_entrega` | Ligante e notas fiscais | Local de entrega de ligante. | 0001 |
| `nota_fiscal` | Ligante e notas fiscais | Nota fiscal de ligante, com quantidade e valor. Desde a 0274 traz também chave de acesso, emitente, valores, transporte, origem (digitada, XML ou PDF) e resumo do arquivo original, que fica em `anexo`. Desde a 0275 traz também `destinatario_cnpj` e `destinatario_nome`, lidos do arquivo da nota. | 0001 |
| `nota_fiscal_item` | Ligante e notas fiscais | Itens da nota fiscal de ligante lida de arquivo (XML ou PDF). | 0274 |
| `tanque_ligante` | Ligante e notas fiscais | Tanque de ligante de uma usina, com capacidade. | 0001 |
| `nc_aviso_prazo` | Não conformidade e tarefas | Reserva de envio do aviso de prazo de não conformidade. | 0238 |
| `nc_cancelamento_pedido` | Não conformidade e tarefas | Pedido de cancelamento de uma não conformidade, com decisão. | 0230 |
| `nc_contestacao` | Não conformidade e tarefas | Contestação de uma não conformidade, com texto e decisão. | 0242 |
| `nc_resumo_semanal` | Não conformidade e tarefas | Reserva de envio do resumo semanal de não conformidades. | 0243 |
| `tarefa` | Não conformidade e tarefas | Tarefa, com título, situação, prioridade e origem. | 0001 |
| `tarefa_atribuicao` | Não conformidade e tarefas | Usuário atribuído a uma tarefa, com papel. | 0001 |
| `tarefa_comentario` | Não conformidade e tarefas | Comentário numa tarefa. | 0001 |
| `tarefa_ficha` | Não conformidade e tarefas | Ligação entre tarefa e ficha de ensaio. | 0001 |
| `tarefa_nc` | Não conformidade e tarefas | Dados de não conformidade de uma tarefa (disposição, causa, ação). | 0001 |
| `tarefa_nc_retorno` | Não conformidade e tarefas | Retorno de uma não conformidade a uma etapa anterior. | 0230 |
| `tarefa_subtarefa` | Não conformidade e tarefas | Subtarefa de uma tarefa. | 0001 |

## Views e funções principais

O aplicativo chama 120 funções distintas por `rpc`. A tabela abaixo mostra as principais. A lista completa está em `app/` (busca por `.rpc("`).

| Nome | Tipo | Para que serve | Migration |
|---|---|---|---|
| `is_tenant_admin` | função | Diz se o usuário administra o cliente | 0001 |
| `user_has_obra` | função | Diz se o usuário tem acesso à obra | 0001 |
| `pode_ver_relatorios` | função | Diz se o papel pode ver relatórios | 0176 |
| `registrar_evento_acesso_app` | função | Grava evento de acesso do aplicativo | 0196 |
| `abrir_lote`, `fechar_lote`, `reabrir_lote` | função | Mudam a situação de um lote de usinagem | 0001 |
| `registrar_saida` | função | Grava a saída de uma carga | 0001 |
| `registrar_descarga` | função | Grava a descarga de uma carga | 0202 |
| `fn_sync_ensaio_campo`, `fn_sync_ponto_coleta`, `fn_sync_status_update` | função | Aplicam operações da fila sem internet | 0001 |
| `fn_sync_aplicacao_cbuq` | função | Aplica a operação de aplicação da fila | 0204 |
| `registrar_emissao_ficha` | função | Grava a emissão de uma ficha | 0228 |
| `ficha_decisao_desde` | função | Consulta decisões de ficha desde uma data | 0182 |
| `restaurar_versao` | função | Restaura uma versão anterior de um registro | 0252 |
| `ligante_conta_abrir` | função | Abre a conta de ligante de uma usina, sem pedido | 0255 |
| `ligante_contas` | função | Devolve as contas de ligante com saldo | 0250 |
| `guarda_carga_definir` | função | Define ou retira o prazo de guarda das cargas do cliente | 0256 |
| `anonimizar_cargas_vencidas` | função | Rotina diária: apaga localização e motorista das cargas vencidas. Só a conexão do dono do banco executa | 0256 |
| `rotinas_situacao` | função | Devolve a situação das rotinas automáticas | 0256 |
| `fn_sync_sondagem_campo` | função | Grava num passo a janela ou o testemunho enviado pelo aplicativo de campo; repetir não duplica | 0257 |
| `health_ping` | função | Teste de saúde da rota `/api/health` | 0001 |
| `amostra_registrar`, `amostra_corrigir`, `amostra_cancelar` | função | Registram, corrigem e cancelam a amostra | 0254 |
| `amostra_envio_despachar`, `amostra_envio_cancelar` | função | Despacham e cancelam o envio de amostras | 0254 |
| `amostra_receber`, `amostra_decidir` | função | Registram a chegada da amostra e a decisão do gestor | 0254 |
| `vw_amostra_situacao` | view | Amostra com a situação calculada | 0254 |
| `vw_laboratorio_*` (10 views) | view | Leituras do papel laboratório (lote, obra, peça, equipamento, limites) | 0227 a 0247 |
| `vw_kpi_*` (6 views) | view | Indicadores de qualidade (CEP, cumprimento, taxa de não conformidade) | 0001 e 0180 |
| `vw_estoque_*_saldo` (4 views) | view | Saldo de estoque de ligante, tanque, pilha e material fresado; o fresado sai em toneladas | 0001 e 0265 |
| `vw_aplicacao_lote` | view | Aplicações por lote | 0197 |
| `vw_rap_massa` | view | Fresagem e transferência em vigor, em toneladas, com a densidade usada e a origem dela | 0265 |
| `vw_lote_massa` | view | Massa produzida, aplicada e devolvida por lote | 0263 |
| `vw_nota_fiscal_usina` | view | Notas fiscais por usina | 0248 |
| `vw_minhas_tarefas`, `vw_tarefas_obra` | view | Tarefas do usuário e da obra | 0001 |
| `km_referencia_copiar` | função | Copia os trechos de um eixo para a referência de km da concessão. Só o administrador do cliente; nenhuma tela a chama | 0267 |
| `pavimento_converter` | função | Converte o km escrito ou a coordenada de cada leitura em km SNV e km PER | 0267, 0269 |
| `gravar_carga_pavimento` | função | Grava a carga de leituras de monitoração do pavimento, inteira ou nenhuma | 0268 |
| `cancelar_carga_pavimento` | função | Cancela uma carga com motivo; a carga fica guardada | 0268 |
| `vw_leitura_pavimento` | view | Leituras das cargas em vigor, com o limite vigente e a situação (atende, em risco, não atende, sem leitura, sem limite) | 0268 |
| `vw_campanha_pavimento_resumo` | view | Km por situação em cada campanha, parâmetro, rodovia, sentido, pista e faixa | 0268 |
| `projetos_ve_preco` | função | Concessões em que a pessoa é administradora do cliente ou gestora: quem lê e grava contrato e preço | 0270 |
| `contratos_da_empresa`, `usinas_da_pessoa` | função | Contratos e usinas das empresas ligadas à pessoa em `usuario_empresa` | 0270 |
| `contrato_vigente` | função | Diz se o contrato vale hoje (até o fim do dia do `vig_fim`, em America/Bahia) | 0270 |
| `contrato_servico_vigente` | view | Um serviço por linha, com o preço da maior data-base | 0270 |
| `contrato_importar_servicos` | função | Cria os serviços que faltam e acrescenta o preço de uma data-base, tudo ou nada | 0270 |
| `pode_ver_valor_obra` | função | Diz se a pessoa vê e grava o valor em reais da produção e da medição (administrador do cliente e gestor da obra) | 0271 |
| `vw_producao_valor`, `vw_periodo_valor` | view | Valor unitário da produção e valor acumulado do período, só para quem pode vê-los | 0271 |
| `producao_definir_valor` | função | Grava o valor unitário de uma produção; só quem vê valor | 0271 |
| `fn_pm_valor_ao_fechar` | função | Gatilho `trg_pm_valor_ao_fechar`: soma o valor da produção quando o período fecha e limpa quando reabre | 0271 |

Fonte dos nomes e das migrations: `db/migrations/*.sql`. As views são 35 no total. Cinco não aparecem em código do aplicativo fora de testes: `vw_estoque_pilha_saldo`, `vw_estoque_tanque_saldo`, `vw_kpi_repeticoes`, `vw_kpi_tempo_medio` e `vw_laboratorio_peca_foto`.

## Como as migrations funcionam

A pasta `db/migrations/` tem 101 arquivos. O arquivo `0001_base.sql` cria a base inteira (109 tabelas). Os arquivos de 0176 a 0275 vêm em sequência sem lacuna. A faixa de 0002 a 0175 fica reservada.

O script `db/tools/migrate.sh` aplica primeiro o shim de plataforma e depois as migrations pendentes. Ele registra cada uma em `supabase_migrations.schema_migrations`. O registro mantém o nome do esquema por herança.

Para o passo a passo, as regras de escrita e os testes de acesso, leia [Banco de dados](../banco.md).
