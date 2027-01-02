# Visão geral do PaviTrack.Studio

Este documento diz o que o sistema faz, quem o usa e como os módulos se ligam. Ele cita o arquivo de cada afirmação. Caminhos partem da raiz do repositório. A estrutura técnica está em [`02-arquitetura.md`](02-arquitetura.md).

## O que o sistema faz

O PaviTrack.Studio controla a qualidade dos materiais de obras rodoviárias e registra de onde cada material veio. O código está sob licença Apache-2.0 (`app/package.json`, `LICENSE`).

O sistema cobre estas atividades:

- Cadastro de usinas, empreiteiras, caminhões, fornecedores, laboratórios e equipamentos.
- Registro da usina: notas fiscais, lotes de usinagem, saídas de carga, conta de ligante e pilhas de RAP.
- Registro da pista: fresagem, descarga pela carga, aplicação e período de medição.
- Laboratório: fichas de ensaio com cálculo, ensaios, estudos de dosagem, concreto moldado e recebimento de testemunhos.
- Acervo: jazidas, sondagens, cadastro rodoviário e superfícies topográficas.
- Gestão: não conformidades, tarefas, indicadores de qualidade e mapas.
- Administração de cada cliente: empresa, obras, usuários, permissões, plano de controle e auditoria.

Cada cliente só vê os próprios dados. O isolamento é feito pelo banco, com a regra de acesso por linha (RLS). A tela não filtra por cliente (`docs/arquitetura.md`, seção "Clientes e isolamento").

## O que o sistema não faz

- Não tem módulo de Planejamento. Ele só está especificado (`README.md`, tabela "O que existe e o que ainda não existe").
- Não liga nem desliga módulos por cliente. Hoje todos os módulos existentes ficam ligados (`README.md`).
- Não descreve a rodovia em células de 20 m. Só existem eixos, obras de arte e perfil (`docs/cadastro-rodoviario.md`, `app/app/(concessao)/cadastro/`).
- Não calcula o dimensionamento do pavimento. A tela guarda o número N e as camadas por cadastro manual (`app/app/(operacao)/dimensionamento/page.tsx`).
- Não bloqueia a usina por saldo de ligante baixo. O saldo baixo só avisa (`app/lib/domain/ligante/conta.ts`).
- Não usa Realtime, funções de borda nem funções do provedor de banco (`docs/decisoes.md`, seção "Arquitetura").
- O aplicativo de campo para Android (`movel/`) registra, sem sinal, a janela de pavimento e o testemunho, com fotos, e quatro fichas de ensaio (frasco de areia, densímetro não nuclear, execução do asfalto e textura). Ele ainda não é distribuído. Os outros registros de campo funcionam no navegador, como PWA.

## Quem usa o sistema

Cada pessoa pertence a um só cliente (`docs/decisoes.md`). O papel por concessão vem do tipo `user_role`, listado em `app/lib/admin/schema.ts` (`USER_ROLES`, `ROLE_LABEL`). Duas funções extras não são papel de concessão: administrador do cliente e Master Admin.

| Papel | Nome na tela | O que faz | Referência |
|---|---|---|---|
| `admin` | Administrador da concessão | Gere a concessão. Valida ficha e encerra retenção de carga. | `app/lib/admin/schema.ts` (`PAPEIS_VALIDAR_FICHA`) |
| `gestor` | Gestor | Vê o menu inteiro da operação. Valida ficha, confere cancelamento de NC e trata pendência de conferência. | `app/lib/nav.ts`, `app/lib/auth.ts` (`podeValidarFicha`) |
| `operador` | Operador | Escreve na obra: notas fiscais, lotes, fresagem, aplicação, ensaios. Preenche ficha, mas não valida. | `db/migrations/0001_base.sql` (`pode_escrever_obra`) |
| `leitor` | Visualizador | Só consulta. Vê relatórios, fichas, mapas, ligantes e acervo. | `app/lib/admin/schema.ts` (`PAPEIS_VER_RELATORIOS`) |
| `fiscal_usina` | Fiscal da usina | Usa o celular na usina. Registra saída de carga, vê lotes e ligantes e cadastra caminhão. | `app/lib/nav.ts` |
| `apontador` | Apontador | Usa o celular na pista. Registra a descarga pela carga. O cadastro de aplicação segue para o gestor decidir. | `app/lib/nav.ts`, `app/lib/admin/schema.ts` (`PAPEIS_REGISTRAR_APLICACAO`) |
| `laboratorio` | Laboratório | Recebe remessa de testemunho e preenche ficha. Não valida. Vê só as telas de laboratório. | `app/lib/admin/schema.ts` (`PAPEIS_PREENCHER_FICHA`, `PAPEIS_RECEBER_REMESSA`) |

Duas funções agem sobre mais de uma concessão:

| Função | O que faz | Referência |
|---|---|---|
| Administrador do cliente (`is_tenant_admin`) | Administra a própria empresa em `/admin`: usuários, obras, permissões, auditoria, plano de controle. | `app/lib/admin/schema.ts` (comentário do módulo), `app/lib/nav.ts` (`acessoAdminDoMenu`) |
| Master Admin (`platform_admin`) | Faz o mesmo em qualquer cliente. Assume um cliente com motivo registrado. Gere concessões e insumos padrão. | `app/lib/platform/master.ts`, `app/lib/nav.ts` |

O menu esconde itens por papel, mas isso não é controle de acesso. A RLS e a checagem de cada tela continuam valendo (`app/lib/nav.ts`, comentário do módulo).

## Mapa dos módulos

O menu tem 11 grupos e 50 itens (`app/lib/nav.ts`, `NAV_GROUP_ORDER` e `NAV_ITEMS`). As rotas ficam em quatro grupos de pastas em `app/app/`: `(operacao)` com 83 páginas, `(concessao)` com 9, `(admin)` com 24 e `(obras)` com 3. Todas as rotas de `(operacao)`, `(concessao)` e `(admin)` aparecem abaixo. A coluna "Rota" usa `[id]` para o identificador do registro.

### Operação: acompanhamento e tarefas

| Módulo | Para que serve | Rota | Pasta em `app/lib` |
|---|---|---|---|
| Visão geral | Resume a obra ativa. | `/home` | `home/` |
| Indicadores | Mostra quantidades de ficha por situação e o controle estatístico. | `/qualidade` | `qualidade/`, `cep/` |
| Mapas | Mostra entidades e camadas analíticas num mapa. | `/mapas` | `mapas/` |
| Tarefas | Lista tarefas em quadro. A aba "Pendências da obra" mostra o que falta fazer. | `/minhas-tarefas`, `/minhas-tarefas/[id]`, `/pendencias` (redireciona) | `tarefa/`, `pendencia/` |
| Não conformidades | Mostra o quadro das NC por etapa. | `/nc` | `tarefa/nc/` |
| Perfil | Dados da pessoa, troca de senha e cancelamento de conta. | `/perfil` | `perfil/`, `conta/` |

### Operação: usina

| Módulo | Para que serve | Rota | Pasta em `app/lib` |
|---|---|---|---|
| Notas fiscais | Registra a NF-e de material. | `/nfe`, `/nfe/[id]` | `nfe/` |
| Ensaios de ligante na usina | Abre a ficha de ensaio a partir de uma NF-e de ligante ou emulsão. | `/usina-ensaios` | `usina/`, `nfe/` |
| Usinagem | Registra o lote de usinagem. | `/lotes`, `/lotes/[id]` | `lote/`, `domain/usinagem/` |
| Saídas de carga | Emite a saída e o ticket da carga. Retém a carga fora da faixa de temperatura. | `/saidas`, `/saidas/impressora` | `carga/` |
| Ligantes | Mostra a conta de ligante de cada usina. | `/ligantes`, `/ligantes/[conta]`, `/estoque-ligante` (redireciona) | `ligante_conta/`, `tanque_ligante/` |
| Pilhas de RAP | Controla pilhas de fresado e transferências para a usina. | `/rap`, `/rap/[id]`, `/rap/transferencias`, `/rap/transferencias/novo`, `/patios-fresado` (redireciona) | `estoque_rap/`, `transferencia_rap/`, `pilha/`, `levantamento_rap/` |
| Densidades | Mostra a densidade de cada material por estado: a média da literatura, com a fonte, ou a medida na obra. | `/densidades` | `densidade/` |
| Usinas | Cadastro de usinas e dos saldos de ligante e RAP. | `/usinas`, `/usinas/novo`, `/usinas/[id]` | `usina/` |
| Caminhões | Cadastro de caminhões com placa, capacidade e três fotos. | `/caminhoes` | `caminhao/` |

### Operação: pista

| Módulo | Para que serve | Rota | Pasta em `app/lib` |
|---|---|---|---|
| Fresagem | Registra a fresagem do pavimento em peso, volume solto ou volume cortado. | `/fresagem`, `/fresagem/novo`, `/fresagem/[id]` | `fresagem/`, `fresado/` |
| Descarga | Registra a descarga lendo o QR do ticket. | `/descarga`, `/descarga/[id]` | `descarga/` |
| Aplicação | Registra a aplicação da massa e mostra o mapa de calor. | `/aplicacoes`, `/aplicacoes/[id]` | `trecho/aplicacao/` |
| Campo | Hub de celular para consultar o ticket e registrar a aplicação. | `/campo`, `/campo/aplicar` | `trecho/aplicacao/` |
| Produção | Lista os períodos de medição e seu detalhe. O valor em reais só aparece para o administrador do cliente e o gestor. | `/producao`, `/producao/[periodoId]` | `trecho/periodo/` |
| Contratos | Lista os contratos com empreiteiras e usinas e mostra os serviços, o preço vigente e o histórico de preços por data-base. Importa a planilha de preços. | `/contratos`, `/contratos/[id]` | `contratos/` |
| Empreiteiras | Cadastro de empreiteiras. | `/empreiteiras`, `/empreiteiras/novo`, `/empreiteiras/[id]` | `empreiteira/` |

### Operação: laboratório

| Módulo | Para que serve | Rota | Pasta em `app/lib` |
|---|---|---|---|
| Fichas de ensaio | Preenche, calcula e valida a ficha de cada ensaio. | `/fichas`, `/fichas/nova`, `/fichas/[id]`, `/fichas/[id]/grade` | `ficha/`, `domain/ficha_catalogo/` |
| Concreto moldado | Registra a moldagem e os corpos de prova. | `/concreto`, `/concreto/[id]` | `concreto/` |
| Ensaios | Lista ensaios de laboratório e de campo. | `/ensaios`, `/ensaios/[id]`, `/ensaios_campo`, `/ensaios_campo/[id]` | `ensaio/`, `ensaio_campo/` |
| Estudos e dosagem | Guarda estudos de traço asfáltico, de solo e de concreto. | `/estudos`, `/estudos/dosagem`, `/estudos/dosagem/novo`, `/estudos/dosagem/[id]`, `/estudos/solo/novo`, `/estudos/solo/[id]`, `/estudos/concreto/novo`, `/estudos/concreto/[id]` | `projeto_dosagem/`, `estudo_solo/`, `estudo_concreto/` |
| Dimensionamento | Guarda o número N e as camadas por trecho. | `/dimensionamento`, `/dimensionamento/novo`, `/dimensionamento/[id]` | `pavimento/` |
| Recebimento de testemunhos | O laboratório confere as peças de cada envio. | `/recebimento` | `testemunho/` |
| Amostras | Registra a amostra na coleta, envia com guia e registra a chegada no laboratório. | `/amostras`, `/amostras/nova`, `/amostras/[id]`, `/amostras/envios/nova`, `/amostras/envios/[id]` | `amostra_campo/`, `domain/amostra/` |
| Etiquetas | Mostra o catálogo das cinco etiquetas de 60 × 40 mm e imprime uma de teste. | `/etiquetas` | `etiquetas/` |
| Laboratórios | Cadastro de laboratórios. | `/laboratorios`, `/laboratorios/novo`, `/laboratorios/[id]` | `laboratorio/` |
| Equipamentos | Cadastro de equipamentos e calibração. | `/equipamentos`, `/equipamentos/novo`, `/equipamentos/[id]` | `equipamento/` |

### Operação: acervo e cadastros

| Módulo | Para que serve | Rota | Pasta em `app/lib` |
|---|---|---|---|
| Jazidas e pedreiras | Acompanha o ciclo de vida da fonte de material. | `/jazidas`, `/jazidas/[id]`, `/jazidas/[id]/campo` | `jazida/`, `jazida_ciclo/`, `jazida_amostragem/` |
| Sondagens | Lista furos, importa dados e mostra o perfil. | `/sondagens`, `/sondagens/importar`, `/sondagens/perfil` | `sondagem/` |
| Envio de testemunhos | Despacha testemunhos ao laboratório e imprime etiquetas. | `/sondagens/testemunho/envios`, `/sondagens/testemunho/envios/nova`, `/sondagens/testemunho/etiquetas` | `testemunho/` |
| Fornecedores | Cadastro de fornecedores. | `/fornecedores`, `/fornecedores/novo` | `fornecedor/` |

### Concessão: telas que valem pela concessão do registro

Este grupo abre mesmo sem obra ativa (`app/app/(concessao)/layout.tsx`).

| Módulo | Para que serve | Rota | Pasta em `app/lib` |
|---|---|---|---|
| Cadastro rodoviário | Eixos, obras de arte e perfil da rodovia. | `/cadastro`, `/cadastro/obras-de-arte`, `/cadastro/perfil` | `cadastro/` |
| Furo de sondagem | Ficha de um furo, com camadas e testemunho. | `/sondagens/[id]` | `sondagem/`, `testemunho/` |
| Envio de testemunhos (detalhe) | Guia e peças de um envio. | `/sondagens/testemunho/envios/[id]` | `testemunho/` |
| Recebimento (detalhe) | Conferência de um envio no laboratório. | `/recebimento/[id]` | `testemunho/` |

### Administração do cliente e da plataforma

O grupo `(admin)` tem layout e menu próprios (`app/lib/nav.ts`, grupos "Implantação", "Pessoas e acesso", "Regras técnicas" e "Plataforma").

| Módulo | Para que serve | Rota | Pasta em `app/lib` |
|---|---|---|---|
| Visão geral da administração | Entrada da área de administração. | `/admin` | `admin/` |
| Minha empresa | Cadastro, logos, cor e prazo automático da NC. | `/admin/minha-empresa` | `admin/` |
| Implantação | Importa a malha por quilômetro. | `/admin/implantacao`, `/admin/implantacao/ajuda-kmz` | `admin/`, `domain/malha/` |
| Projetos, lotes e obras | Hierarquia concessão, lote e obra. | `/admin/projetos`, `/admin/lotes`, `/admin/obras`, `/admin/obras/[id]` | `admin/` |
| Trechos homogêneos | Revisa trechos, divisão das obras e acessos. | `/admin/trechos` | `admin/` |
| Superfícies topográficas | Leitura de superfícies, arquivos e pontos. | `/admin/superficies` | `admin/superficie/` |
| Tipos de obra | Tipos de obra da malha. | `/admin/tipos-obra` | `malha/` |
| Usuários e permissões | Cadastro de usuários, papéis e matriz de permissões. | `/admin/usuarios`, `/admin/usuarios/[id]`, `/admin/permissoes` | `admin/`, `neon/usuarios.ts` |
| Privacidade | Política de privacidade do cliente. | `/admin/privacidade` | `lgpd/` |
| Auditoria | Eventos de acesso e de alteração. | `/admin/auditoria` | `admin/`, `auditoria/`, `platform/` |
| Plano de controle | Limites de aceite, fichas habilitadas e portões de validação. | `/admin/plano-controle` | `plano_controle/`, `limite_aceite/`, `fe_habilitada/`, `gate/` |
| Camadas de pavimento | Catálogo de tipos de camada. | `/admin/pavimento-camadas` | `pavimento/` |
| Sondagens (regras) | Unidades geotécnicas e cota da malha. | `/admin/sondagens/unidades`, `/admin/sondagens/cota-malha` | `sondagem/` |
| Concessões (Master Admin) | Lista e detalhe das concessões de todos os clientes. | `/admin/clientes`, `/admin/clientes/[id]` | `admin/`, `platform/` |
| Master Admins | Concede e revoga o perfil de plataforma. | `/admin/master-admins` | `platform/` |
| Insumos padrão | Catálogo de insumos da plataforma. | `/admin/insumos` | `insumo/` |

Outras rotas ficam fora desses três grupos:

- `(auth)`: `/login`, `/convite`, `/recuperar-senha`, `/recuperar-senha/nova`, `/restaurar-conta`, `/restaurar-conta/nova`.
- `(obras)`: `/obras` (escolha de obra com mapa), `/painel` (painel do cliente) e `/clientes` (escolha de cliente do Master Admin).
- Públicas: `/c` e `/c/[codigo]` (ticket digital da carga), `/termos`, `/privacidade`, `/privacidade/[slug]`. A rota `/aceite` pede o aceite dos Termos.
- Impressão: `/etiquetas/testemunho`, `/etiquetas/concreto`, `/etiquetas/amostra`, `/etiquetas/equipamento`, `/etiquetas/jazida`, `/etiquetas/teste`, `/etiquetas/catalogo`, `/guias/testemunho` e `/guias/amostra`.
- API: 18 route handlers em `app/app/api/`, entre eles `/api/sync` (fila offline), `/api/health` e `/api/fichas/[id]/export`.

## Caminho do material

O material segue da fonte até a pista e o ensaio. Cada etapa deixa um registro ligado ao anterior.

```mermaid
flowchart TD
  J["Jazida ou pedreira"] -->|"é origem do componente"| T["Traço"]
  T -->|"define a mistura"| U["Usina (lote de usinagem)"]
  F["Fresagem na pista"] -->|"gera RAP"| P["Pilha de RAP"]
  P -->|"transfere RAP"| U
  N["Nota fiscal de ligante"] -->|"abastece"| C["Conta de ligante da usina"]
  C -->|"desconta teor da massa"| U
  U -->|"emite saída e ticket"| S["Saída de carga"]
  S -->|"temperatura fora da faixa retém"| R["Carga retida e NC"]
  S -->|"QR do ticket libera"| D["Descarga na pista"]
  D -->|"liga à aplicação do dia"| A["Aplicação"]
  A -->|"gera amostra e ficha"| E["Ficha de ensaio"]
```

Notas sobre o diagrama:

- O ensaio de ligante parte da NF-e (`app/app/(operacao)/usina-ensaios/page.tsx`). A ficha nasce ligada à nota.
- A conta de ligante desconta o teor da receita sobre a massa produzida (`db/migrations/0250_ligante_saldo_extrato.sql`, função `fn_ligante_movimentos`). A nota fiscal não soma ao saldo.
- A transferência de RAP é o caminho de entrada de RAP numa usina sem registro automático (`app/lib/transferencia_rap/schema.ts`).
- A descarga liga a carga à aplicação do dia (`app/lib/descarga/schema.ts`). Carga retida, cancelada ou já descarregada não vira aplicação (`db/migrations/0001_base.sql`, função `fn_descarga_gravar`).
- A ficha dos lotes FE20 e FE22 entra na média do lote (`app/lib/ficha/status.ts`, `FE_CODES_COM_LOTE`).

A jazida chega ao lote pelo traço: cada componente do traço pode apontar a jazida de origem (`projeto_dosagem_componente.origem_id` em `db/migrations/0001_base.sql`). A jazida também se liga ao estudo de solo (`estudo_solo.jazida_id`). O campo de origem é opcional nos dois casos.

## Regras de negócio críticas

Cada regra mora no banco, em `lib/domain/` ou nos dois. O banco repete as travas que a tela mostra. Os arquivos abaixo foram abertos para esta lista.

### 1. Retenção de carga fora da faixa de temperatura

- A saída de carga fica com situação `retida` quando a temperatura sai da faixa (`db/migrations/0001_base.sql`, função `fn_saida_gravar`).
- A faixa é o alvo do traço mais ou menos a tolerância. A tolerância padrão é 5 °C. Sem alvo, a faixa padrão vai de 145 °C a 177 °C. O cliente ou a obra podem trocar esses números em `limite_aceite` (`db/migrations/0001_base.sql`, função `faixa_temperatura_saida`).
- A retenção abre uma NC na mesma transação (`fn_nc_carga_retida`).
- Carga retida não se cancela e não vale para descarga (`fn_saida_gravar`, `fn_descarga_gravar`).
- O fiscal informa o destino com foto e observação. O único destino é "Retorno à usina" (`app/lib/carga/status.ts`, `RETENCAO_DESTINOS`).
- Só o gestor ou o administrador encerra a retenção, e só depois do destino (`app/lib/carga/actions.ts`, `db/migrations/0001_base.sql`, função `encerrar_retencao`).
- A saída sem internet segue a mesma função de gravação (`fn_sync_saida` chama `fn_saida_gravar`).

> **Revisão do responsável:** a tolerância de 5 °C e a faixa de 145 °C a 177 °C são valores padrão do banco. Confirmar a fonte técnica deles. A tela de limites diz "Padrão do sistema, sem fonte confirmada".

### 2. Não conformidade e cancelamento por duas pessoas

- A NC tem etapas fixas: aberta, disposição, análise de causa, ação corretiva, verificação de eficácia, encerrada e cancelada (`app/lib/tarefa/nc/status.ts`, `ETAPAS_NC`).
- A NC avança uma etapa por vez e pode voltar a qualquer etapa anterior. Voltar exige motivo escrito (`transicaoNcPermitida`, migration `db/migrations/0230_nc_segunda_entrega.sql`).
- Ninguém cancela a NC por movimento. Quem quer cancelar faz um pedido com categoria, motivo e evidência (`app/lib/tarefa/nc/cancelamento.ts`).
- Outra pessoa confere o pedido: outro gestor da obra ou o administrador do cliente. Quem pediu não confirma. Sem outra pessoa, a NC fica aberta (`db/migrations/0230_nc_segunda_entrega.sql`, funções `nc_cancelamento_pedir` e `nc_cancelamento_decidir`).
- Com pedido em conferência, a NC não se encerra (`app/lib/tarefa/nc/cancelamento.ts`).
- A NC automática de ficha reprovada ganha responsável e prazo. O prazo padrão é 7 dias corridos, de 1 a 90, por cliente (`db/migrations/0230_nc_segunda_entrega.sql`).

### 3. Validação de ficha de ensaio

- A ficha tem sete situações: rascunho, em coleta, em ensaio, validado, reprovado, repetido e descartado (`app/lib/ficha/status.ts`, `FICHA_TRANSICOES`).
- Só o administrador do cliente ou o gestor da obra valida, reprova ou manda repetir (`app/lib/ficha/status.ts`, `ehValidadorFicha`). O laboratório e o operador não validam.
- Validar, reprovar, repetir e descartar exigem justificativa de pelo menos 20 caracteres. Para "validado", o portão `validar_ficha` pode mudar essa exigência (`exigeJustificativaFicha`, `app/lib/ficha/queries.ts`).
- A ficha só vira "validado" com todos os campos obrigatórios preenchidos (`app/lib/ficha/queries.ts`, `updateFichaStatus`).
- O servidor recalcula a ficha a cada mudança de situação (`app/lib/ficha/calculo.ts`, `calcularParaGravar`).
- Ficha em situação final não aceita edição. A política `ficha_write` e o gatilho `fn_ficha_trava_final` recusam quem não é validador (`db/migrations/0001_base.sql`).
- Reprovar a ficha, ou validá-la com resultado "Não conforme", abre uma NC automática. Se a abertura falhar, o sistema só registra o aviso no log (`app/lib/ficha/queries.ts`, `updateFichaStatus`).

### 4. Conta de ligante

- A conta nasce no primeiro pedido, ou quando o gestor a abre sem pedido (`db/migrations/0255_ligante_serie_e_conta_sem_pedido.sql`). O saldo começa na primeira medição do tanque (`db/migrations/0250_ligante_saldo_extrato.sql`).
- A chegada exige número e série da nota. Chegada anterior à `0255` aparece como "série não informada".
- Quem mede informa volume e temperatura. O banco calcula as toneladas, com o volume corrigido para 20 °C (`db/migrations/0253_ligante_correcao_temperatura.sql`). As fontes estão na [parte 8](08-fontes-dos-calculos.md).
- O saldo é a abertura, mais as chegadas confirmadas, menos o ligante das massas produzidas (peso da carga vezes o teor da receita), menos as saídas diretas, mais ou menos os ajustes decididos (`fn_ligante_movimentos`).
- Carga retida e lote bloqueado contam como massa produzida. Carga cancelada não conta.
- O consumo do ensaio de laboratório aparece ao lado e não muda o saldo.
- A situação da conta é "não aberta", "em dia", "saldo baixo" ou "divergência". Saldo negativo é divergência. Saldo abaixo do mínimo é saldo baixo. Só avisa, nunca bloqueia (`app/lib/domain/ligante/conta.ts`, `situacaoConta`).
- Depois do primeiro lote, o ligante e o teor da receita não mudam (`db/migrations/0250_ligante_saldo_extrato.sql`, item 5 do cabeçalho).

### 5. Envio de testemunho ao laboratório

- O testemunho só pode ser enviado se foi extraído e tem pelo menos uma camada (`app/lib/domain/testemunho/envio.ts`, `motivoSemEnviar`). O banco confere de novo.
- O envio escolhe o laboratório de destino, que é obrigatório. A guia recebe número automático por concessão, como G-0001 (`db/migrations/0244_testemunho_envio_laboratorio.sql`).
- O testemunho vai inteiro, com todas as camadas, numa caixa. O limite é 200 testemunhos e 50 caixas por envio (`app/lib/domain/testemunho/envio.ts`).
- Depois de despachado, só o gestor da concessão ou o administrador do cliente retira peça ou cancela o envio, com motivo escrito (`app/lib/testemunho/envio.ts`, `app/lib/auth.ts`, `podeCancelarRemessa`).
- A última peça não se retira. Quem quer tirá-la cancela o envio (`db/migrations/0244_testemunho_envio_laboratorio.sql`).
- Quando o laboratório começa a receber, o envio não se cancela mais. Só sai a peça que não chegou (`FRASES_MUDANCA` em `app/lib/testemunho/envio.ts`).
- O laboratório confere cada peça como íntegra, trincada, quebrada, desagregada ou não chegou. Peça danificada exige foto (`app/lib/domain/testemunho/recebimento.ts`).

### 6. Amostra da coleta ao laudo

- Campo, usina e laboratório registram a amostra. Cada uma recebe um código por cliente, como AM-000001, que serve a vários ensaios (`db/migrations/0254_amostra_campo.sql`).
- A obra envia as amostras com guia numerada por concessão, como GA-0001. O laboratório registra como cada uma chegou.
- Amostra que não chega em ordem exige foto. O gestor decide entre ensaiar assim mesmo e pedir nova amostra, com motivo.
- A ficha dos ensaios de mistura, ligante, solo e agregado só é validada com uma amostra recebida. A umidade (FE36) aceita amostra, mas não exige. Ficha aberta antes da `0254` não exige (`app/lib/domain/amostra/amostra.ts`, `exigeAmostra`).
- Amostra registrada depois de aberta a ficha sai marcada no laudo.
- O laboratorista responsável, marcado no cadastro do laboratório, assina a ficha antes de o gestor validar ou reprovar. O PDF só sai assinado, e corrigir a ficha anula a assinatura (`db/migrations/0259_ficha_assinatura.sql`).

## Glossário

| Termo | Significado no código | Onde aparece |
|---|---|---|
| Cliente (`tenant`) | Empresa dona dos dados. Topo da hierarquia. | `docs/arquitetura.md` |
| Concessão (`projeto`) | Contrato rodoviário do cliente. Tem membros com papel. | `docs/arquitetura.md` |
| Obra | Frente de serviço dentro da concessão. É a obra ativa que filtra as telas. | `app/lib/auth.ts` |
| Trecho | Segmento da obra com rodovia e quilômetros. | `app/lib/trecho/` |
| RLS | Regra de acesso por linha no Postgres. Isola os clientes. | `db/tests/rls_isolation_test.sql` |
| FE | Código da ficha de ensaio, como FE02 ou FE20. | `app/lib/domain/ficha_catalogo/` |
| Ficha de ensaio | Registro de um ensaio, com campos, cálculo e situação. | `app/lib/ficha/` |
| Traço (`projeto_dosagem`) | Receita da mistura, com teor de ligante e temperatura alvo. | `app/lib/projeto_dosagem/` |
| NF-e | Nota fiscal eletrônica de material. | `app/lib/nfe/` |
| Lote de usinagem | Conjunto de cargas produzido numa usina com um traço. | `app/lib/lote/` |
| Saída de carga | Registro da carga que sai da usina, com ticket, peso e temperatura. | `app/lib/carga/` |
| Ticket | Comprovante digital da carga, aberto por QR. A rota `/c/[codigo]` é pública. | `app/app/c/` |
| Retida | Situação da carga com temperatura fora da faixa. | `app/lib/carga/status.ts` |
| Descarga | Registro de recebimento da carga na pista. | `app/lib/descarga/` |
| Aplicação | Lançamento da massa asfáltica no trecho. | `app/lib/trecho/aplicacao/` |
| Período de medição | Janela mensal que reúne aplicações para medição. | `app/lib/trecho/periodo/` |
| RAP | Material fresado reaproveitado, guardado em pilhas. | `app/lib/estoque_rap/` |
| Conta de ligante | Saldo teórico de ligante de uma usina. | `app/lib/ligante_conta/` |
| NC | Não conformidade. Tem etapas, responsável e prazo. | `app/lib/tarefa/nc/` |
| Disposição | Decisão sobre o material não conforme: usar como está, retrabalhar ou remover. | `app/lib/tarefa/nc/status.ts` |
| Testemunho | Peça extraída do pavimento. O código gerado é CPA-0001. | `app/lib/testemunho/`, `db/migrations/0233_testemunho_codigo_cpa.sql` |
| Janela de pavimento | Abertura no pavimento para ver camadas. | `app/lib/domain/sondagem/janela_pavimento.ts` |
| Gmm | Densidade máxima da mistura, passada da ficha FE34 a outras fichas. | `app/lib/ficha/gmm_ref.ts` |
| Fator de pagamento (FP) | Fator calculado sobre os ensaios do lote. | `app/lib/lote/calcula_fp.ts`, `app/lib/domain/fator-pagamento/` |
| Portão (`gate`) | Regra configurável que muda a exigência de uma ação, como validar ficha. | `app/lib/gate/` |
| Master Admin | Perfil de plataforma (`platform_admin`). | `app/lib/platform/master.ts` |
