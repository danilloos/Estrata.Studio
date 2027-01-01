# Cadastro Rodoviário

Especificação da capacidade de cadastro da rodovia em células de 20 m. É o contrato para quem vai construí-la. As decisões citadas como "D1" a "D21" estão em `docs/decisoes.md`, seção "Cadastro Rodoviário".

Onde aparece **CONFERIR**, o número, a norma ou o formato não tem origem confirmada. Não use como regra fechada antes de conferir.

## 1. O que é

O cadastro descreve a plataforma da rodovia como uma malha de **pixels de pavimento**. Cada pixel é o cruzamento de três chaves:

| Chave | O que é |
|---|---|
| Eixo | Uma linha de pavimento contínuo com medida própria: pista simples, cada pista de uma pista dupla, marginal, alça, rotatória ou acesso |
| Célula | Um trecho de 20 m do eixo (D1) |
| Posição transversal | Faixa de rolamento, acostamento, faixa de segurança, canteiro, faixa adicional, faixa de mudança de velocidade ou baia |

Sobre os pixels o cadastro guarda largura, comprimento e área, e liga a eles a estrutura do pavimento, os serviços executados (construção, recuperação, conserva) e as obras previstas, ao longo de todo o ciclo de vida.

Para que serve:

- Selecionar pixels devolve a **área somada** (m²) e a **extensão em faixa·km**, por posição e no total. Exemplo: 1 faixa·km com 3,60 m de largura = 3.600 m².
- A mesma seleção é o quantitativo para orçar fresagem, recapeamento ou microrrevestimento.
- O cadastro responde tanto "onde começa a terceira faixa" (km exato) quanto "quais pixels têm terceira faixa".
- O cadastro responde "como era a seção em uma data passada": nada é apagado, tudo tem vigência.

## 2. Onde fica

- **Camada:** Núcleo. Fica sempre ligado para todo cliente (D20). Não depende da tabela de módulos por cliente. Execução e Planejamento leem o cadastro; o cadastro não importa nada desses módulos.
- **Código:** `app/lib/cadastro/` (`actions.ts`, `queries.ts`, `schema.ts`, `status.ts`) e `app/lib/domain/cadastro/` (cálculo puro). Componentes em `app/components/cadastro/`. Quando a pasta `lib/nucleo/` existir, o assunto muda para lá sem mudar de regra.
- **Rota:** `app/app/(concessao)/cadastro/`. O grupo `(concessao)` abre sem obra ativa e decide a escrita pela concessão.
- **Banco:** tabelas no esquema `public`, todas com `tenant_id` e `projeto_id` (a concessão), RLS ligada e políticas no padrão da malha: `tenant_id = current_tenant_id()` e `projeto_id in user_project_ids()`, com as funções chamadas por `(select ...)`, nunca por linha.
- **Tabelas derivadas** (células, pixels, seção resolvida, estrutura vigente) são gravadas só pelas funções de regeneração, que rodam como dono. Para o usuário elas são só leitura, no padrão de `trecho_homogeneo`.
- **Sem funções de borda e sem serviço externo.** A segmentação e a regeneração da grade são funções SQL. O cálculo de largura a partir dos parâmetros da seção fica em `lib/domain/cadastro/`, puro e testado.

## 3. Regras decididas

### 3.1 Célula e endereço

1. A célula tem **20 m** de comprimento (D1). São 50 células por km de eixo.
2. Todo lugar da rodovia tem **dois endereços aceitos** em busca e em lançamento: km da concessão e km SNV (D2). O sistema converte um no outro nos dois sentidos, interpolando entre marcos vizinhos.
3. A grade é **cortada em km SNV** (D3). As células começam em múltiplos de 0,020 km do km SNV. A chave da célula leva o código do trecho SNV, porque o km SNV recomeça entre trechos. O km da concessão de cada célula é calculado e guardado na célula.
4. A versão do SNV é a **202607A**, a dos marcos da malha atual, **congelada** (D4). Versões futuras do SNV entram por tabela de equivalência, sem recortar a grade.
5. Marco sem km SNV ou sem trecho SNV fica fora da grade.
6. Marginais, acessos e alças não existem no SNV. Têm estaqueamento próprio, a partir de 0, amarrado ao km SNV do eixo principal no início (e no fim, na marginal).
7. O comprimento real da célula é um campo. A primeira e a última célula, as igualdades de quilometragem e os ramos raramente fecham em 20 m.
8. **Eventos guardam os dois endereços.** Todo registro com km exato (seção, componente, serviço, terrapleno) guarda a medida no eixo e o km da concessão. Se a grade precisar ser refeita, nenhum evento se perde.

### 3.2 Posição transversal e numeração das faixas

1. A posição transversal tem **código fixo**, contado a partir do eixo para fora, e não acompanha a pintura vigente. Faixa renumerada por obra não move o histórico.
2. **Faixa 1 é a mais interna** (a mais próxima do eixo ou do canteiro). A numeração cresce ao se afastar do eixo (D5). A regra vale em todo o sistema, não só no cadastro.
3. Códigos de posição:

| Código | Posição |
|---|---|
| `CC` | Canteiro central. Só no eixo da pista crescente (D16) |
| `AI` | Acostamento ou faixa de segurança interna |
| `F1` a `F6` | Faixas de rolamento; `F1` é a mais interna |
| `FA` | Faixa adicional (terceira faixa de subida, faixa de ultrapassagem) |
| `FX` | Faixa de aceleração, desaceleração ou entrelaçamento |
| `AE` | Acostamento externo |
| `BD` | Baia, refúgio ou parada de ônibus |

   Em pista simples, um sufixo indica o lado: `F1-C`, `F1-D`, `AE-C`, `AE-D` (crescente e decrescente).
4. O número de faixas vai de 1 a 6 por eixo e sentido. Não há limite em `F3`.
5. Nas tabelas que já existem (`trecho`, `saida_carga`, `descarga_carga`), a lista de faixas muda para a numeração nova. Os registros gravados migram diretamente: `faixa_a` → faixa 1, `faixa_b` → faixa 2, `faixa_c` → faixa 3, sem revisão por obra (D6). Os códigos exatos da lista nova e o destino de `central` estão em "Pontos abertos".
6. **Acostamento antigo sem lado.** Os registros gravados como "acostamento" não dizem se é interno ou externo. Eles entram na malha com o lado "não informado" e com um aviso. O gestor corrige o lado. Até a correção, o acostamento sem lado não soma em nenhum dos dois lados.

### 3.3 Eixos

| Tipo | Código | Regra |
|---|---|---|
| Pista simples | `PS` | Um eixo para os dois sentidos |
| Pista dupla, sentido crescente | `PC` | Um eixo por pista; km herdado do eixo de referência da rodovia |
| Pista dupla, sentido decrescente | `PD` | Idem; mantém o km crescente da rodovia |
| Via marginal | `MD`, `ME` | Eixo próprio, lado direito ou esquerdo, amarrado ao eixo principal no início e no fim |
| Alça ou ramo | `RA` | Eixo próprio, estaqueado de 0 a partir do nariz; pertence a um dispositivo; liga eixo de origem e de destino |
| Rotatória | `RT` | Eixo fechado, estaqueado no sentido de circulação |
| Acesso | `AC` | Eixo próprio, curto; acesso muito curto tem uma única célula de comprimento real |

1. Pista dupla são **dois eixos** (`PC` e `PD`). O canteiro é cadastrado uma vez, **no eixo da pista crescente** (D16).
2. Marginal e acesso têm sempre eixo independente, com estaqueamento, greide, seção, células e pixels próprios. Nunca são colunas do eixo principal.
3. Toda alça pertence a um dispositivo. O dispositivo lista seus ramos, rotatórias e faixas auxiliares, e assim soma a área do trevo inteiro.
4. **A fronteira entre pista e alça é o nariz físico.** Antes dele, o pavimento é faixa `FX` do eixo principal; depois, é pixel do eixo `RA`. Assim a área do nariz não conta duas vezes nem fica de fora.
5. O eixo principal de cada rodovia e UF nasce dos marcos de `malha_marco`, sem digitação.
6. **Só o administrador do cliente cria e altera eixos e dispositivos.** A regra vale na tela e no banco.

### 3.4 Fonte da verdade e grade derivada

1. A fonte da verdade são os **eventos lineares com km exato**. A grade de células e pixels é **derivada**: uma função SQL a regenera por eixo e intervalo a cada mudança.
2. Ninguém edita pixel. Edita-se o evento; a grade é refeita.
3. Um atributo de evento vale para a célula quando cobre **mais da metade** do comprimento dela (regra de predominância). Larguras variáveis entram pela **média ponderada** na célula.
4. **Existente, planejado e executado são cenários** do mesmo banco (`EXISTENTE`, `PLANEJADO`, `EXECUTADO`); no greide (`eixo_greide_piv`) só há `PLANEJADO` e `EXECUTADO` desde a `0213`, porque o existente é o terreno primitivo da topografia. Todo registro tem vigência (data de início e de fim). Fim vazio = vigente. **Nada é apagado:** obra nova encerra a vigência do registro anterior e cria outro.
5. **Existência é separada da largura.** "Sem acostamento" é `existe = não`, não largura zero. Componente inexistente não gera pixel.
6. **Regra enxuta.** A regra da grade (corte em células, predominância, média ponderada, áreas) existe uma vez, no banco. O TypeScript só espelha para a tela e para o teste, e um teste de paridade compara os dois. Regra duplicada sem teste que a compare não entra.

### 3.5 Pixel e desenho

1. A tabela de pixel guarda **só atributos**: chave, largura, comprimento e área. **Não guarda polígono** (D7).
2. A tela desenha a malha com **three.js dentro do MapLibre**, por textura de dados ou malha instanciada (D8). O servidor manda um vetor compacto (posição, largura, valor temático) por intervalo pedido, nunca GeoJSON de pixel.
3. Para QGIS e exportação geográfica, o polígono do pixel é **calculado sob demanda** por função PostGIS, só do trecho pedido (D9). A função desloca o eixo lateralmente pelas larguras cadastradas.
4. Banco: PostgreSQL com PostGIS, o mesmo do produto (D10).

### 3.6 Fontes e escopo de carga

1. Eixos, larguras, greide e taludes vêm de **LiDAR móvel e ortofoto** (D11). O projeto as built não é fonte primária; entra como referência.
2. A primeira carga é **uma concessão inteira**, sem trecho piloto (D12). A carga é em lote por rodovia.
3. A **estrutura existente** vem de sondagens, poços e projetos antigos, sem GPR (D14). A estrutura de um furo é estendida ao trecho entre furos, com campo de **confiabilidade**.

### 3.7 Serviços, conserva e lançamento pela contratada

1. Cada intervenção é registrada **uma vez**, com km exato e posições atingidas. O sistema a distribui pelos pixels. O histórico de um pixel é a lista, por data, dos serviços que o tocaram.
2. A ligação serviço × pixel guarda a **fração da área** coberta (0 a 1). Remendo parcial entra com fração menor que 1 e não conta o pixel inteiro.
3. A **conserva rotineira** (remendo, tapa-buraco, selagem) é registrada **por pixel, com fração de área** (D13), como qualquer intervenção.
4. A contratada lança o serviço **por formulário**; a engenharia **valida** (D17). Estados do lançamento: `lancado`, `validado`, `rejeitado`. **Só o lançamento validado altera estrutura e greide.**
5. A conserva é lançada na interface do empreiteiro e reaproveita o que já existe: contrato (`obra_empreiteira`), medição mensal (`periodo_medicao`, por obra e empreiteira) e trava de período fechado. Período fechado continua travando a inclusão, a edição e a exclusão. Hoje nenhum usuário é ligado a uma empreiteira; o acesso da contratada está em "Pontos abertos".
6. Fresagem remove espessura do topo da estrutura; recapeamento empilha camada. A estrutura vigente do pixel é o resultado acumulado.
7. A estrutura original entra como o primeiro serviço de cada pixel, com data e fonte, mesmo quando vem de sondagem.
8. Recapeamento com espessura líquida positiva marca o perfil do greide do trecho como desatualizado (gabarito sob viaduto, drenagem).

### 3.8 Corte e aterro

Na primeira fase o terrapleno guarda **condição, altura, inclinação, área de face e área em planta** (D15), por eixo, lado e trecho. Áreas de seção e volumes ficam para depois.

### 3.9 Consulta e integrações da primeira fase

1. Consulta (D18): aplicativo web com seleção de pixels, leitura pelo QGIS e exportação Excel.
2. Integrações da primeira fase (D19): seções homogêneas para SGP e HDM-4; relatórios de monitoração da ANTT; Civil 3D e BIM (alinhamento, greide, seções); orçamento de Capex (quantitativos por seleção de pixels).

### 3.10 Início

A capacidade começa depois de a instalação básica estar pronta (D21). As migrations do cadastro seguem a numeração deste repositório (`0176` em diante, sem lacuna: `docs/banco.md`).

## 4. Modelo de dados

Convenções para todas as tabelas: `id uuid`, `tenant_id`, `projeto_id`, `criado_em`, `atualizado_em`. Medidas em metros com duas casas, salvo indicação. Km em `numeric(10,3)`. Campo vazio = "não levantado"; zero = "não existe" só onde a tabela não tem campo de existência.

Nas tabelas de evento: `eixo_id`, `med_ini`, `med_fim` (medida no eixo: km SNV nos eixos principais, estaca própria nos demais), `km_conc_ini`, `km_conc_fim` (km da concessão, calculado na gravação), `cenario`, `vig_ini`, `vig_fim`, `fonte`, `dt_levantamento`.

Os nomes abaixo são os do projeto da capacidade. Qualquer troca de nome se faz antes da primeira migration.

### 4.1 Rede

**`eixo`**: cada linha de pavimento contínuo.

| Coluna | Tipo | Significado |
|---|---|---|
| `codigo` | text | Ex.: `BR116BA-PC`, `BR116BA-MD-03`, `BR116BA-RA-0412-2`. Único por concessão |
| `rodovia`, `uf` | text | Como em `malha_marco` |
| `tipo` | text | `PS`, `PC`, `PD`, `MD`, `ME`, `RA`, `RT`, `AC` (lista com teste de paridade) |
| `sentido` | text | `crescente`, `decrescente`; vazio em `PS` e `RT` |
| `eixo_pai_id` | uuid | Eixo principal ao qual se amarra (marginal, alça, acesso) |
| `dispositivo_id` | uuid | Dispositivo do ramo ou da rotatória |
| `lado` | text | `D` ou `E`, para marginal e acesso |
| `amarracao_ini`, `amarracao_fim` | numeric(10,3) | Km SNV do eixo principal no início e no fim |
| `geom` | geometry(LineStringM, 4326) | Linha com medida; nos eixos principais, uma parte por trecho SNV (tabela seguinte) |
| `cenario`, `vig_ini`, `vig_fim` | | Um eixo planejado (pista nova de duplicação) nasce em `PLANEJADO` |

Restrições: `eixo_pai_id` obrigatório em `MD`, `ME`, `RA`, `AC`; `dispositivo_id` obrigatório em `RA`; `sentido` obrigatório em `PC` e `PD`.

**`eixo_snv`**: as partes do eixo principal, uma por trecho SNV.

| Coluna | Tipo | Significado |
|---|---|---|
| `eixo_id`, `ordem` | | Parte do eixo, em ordem de percurso |
| `versao_snv` | text | `202607A` |
| `trecho_snv` | text | Código do trecho SNV |
| `km_snv_ini`, `km_snv_fim` | numeric(10,3) | Medida da parte |
| `km_conc_ini`, `km_conc_fim` | numeric(10,3) | Km da concessão nos extremos |
| `geom` | geometry(LineStringM, 4326) | M = km SNV |

Restrição: partes do mesmo eixo não se sobrepõem em km SNV dentro do mesmo trecho SNV.

**`dispositivo`**: interseção, trevo, retorno. Colunas: `codigo`, `tipo`, eixo e km de referência. Os ramos e rotatórias apontam para ele por `eixo.dispositivo_id`.

**Já existe (migration `0203`):** `eixo`, `eixo_snv` e `dispositivo`, as funções `cadastro_km_snv`, `cadastro_km_conc` e `cadastro_gerar_eixos_principais`, a lista de eixos em `/cadastro` e o módulo puro `lib/domain/cadastro/km.ts`. Particularidades do que foi construído:

- `eixo.geom` é a linha por todos os marcos da rodovia e UF, com M = km da concessão; `eixo_snv.geom` é a linha de cada parte, com M = km SNV. Uma parte é uma sequência de marcos vizinhos do mesmo trecho SNV; marco sem km SNV ou sem trecho SNV encerra a parte e fica fora; parte com um marco só não gera linha.
- `eixo_snv.km_snv_ini` e `km_snv_fim` seguem a ordem do percurso (km da concessão crescente), então num trecho com SNV em sentido oposto `km_snv_ini` é maior que `km_snv_fim`. A restrição de sobreposição compara o intervalo `[min, max)`.
- A geração cria o eixo principal como `PS`, cenário `EXISTENTE`, vigente desde o dia da geração, com código `<rodovia sem símbolos><UF>-PS`. Transformá-lo em `PC` e `PD` é decisão das fatias seguintes.
- `dispositivo` guarda `codigo`, `tipo` (`intersecao`, `trevo`, `retorno`), `eixo_ref_id` e `km_ref`.
- A última célula de cada trecho SNV tem comprimento livre, e desvios do passo do SNV são aceitos: a conversão de km interpola sem cortar nem corrigir, e nenhum marco é alterado.

**`km_referencia` (migration `0267`)**: cópia própria de `eixo_snv` usada pela monitoração do pavimento, por rodovia, UF e trecho SNV, com km SNV, km PER (o da concessão) e traçado 2D. Mudar o eixo não muda a conversão de leituras já gravadas. A função `km_referencia_copiar(eixo, rodovia, uf, fonte)`, só do administrador do cliente, troca os trechos da rodovia e UF; hoje nenhuma tela a chama. `pavimento_converter` usa a coordenada se ela está a até 100 m do traçado; senão usa o km escrito. Detalhe em `docs/banco.md`.

**`snv_equivalencia`**: tabela de equivalência entre a versão congelada e uma versão posterior do SNV, e entre o km SNV e outras referências (km de placa, estaca de projeto). Colunas: versão de origem e de destino, trecho, km de origem, km de destino. Nasce quando chegar a primeira versão nova.

### 4.2 Greide

**`eixo_greide_piv`**: perfil de projeto ou as built, por PIV.

| Coluna | Tipo | Significado |
|---|---|---|
| `eixo_id`, `trecho_snv`, `km_piv` | | Chave com `cenario` e vigência; `km_piv` é km SNV do trecho |
| `cota_piv` | numeric(8,3) | m |
| `rampa_entrada_pct`, `rampa_saida_pct` | numeric | %, com sinal no sentido crescente da medida |
| `comp_curva_m`, `km_pcv`, `km_ptv` | | Curva vertical parabólica; zero se não houver |
| `tipo_curva` | text | `concava`, `convexa` |
| `valor_k` | numeric | Derivado: comprimento / diferença algébrica de rampas |

**`eixo_perfil`**: perfil levantado.

| Coluna | Tipo | Significado |
|---|---|---|
| `eixo_id`, `trecho_snv`, `km` | | Cota a cada 10 m, mais pontos notáveis (encontro de OAE, nariz); `km` é km SNV do trecho |
| `cota_m` | numeric(8,3) | Altitude ortométrica do eixo |
| `fonte` | text | `malha_cota` (primeira fonte), `lidar`, `gnss`, `topografia`, `bim` |
| `precisao_m`, `dt_levantamento` | | |
| `datum_vertical` | text | Referência vertical da cota, gravada em cada linha. O terreno primitivo levantado por GPS fica como `elipsoidal` (migration `0214`). Cotas de referências diferentes não são comparadas entre si |
| `desatualizado` | boolean | Marcado por serviço validado com espessura líquida positiva |

Derivados por célula, nunca digitados: cota inicial e final, rampa média `(cota_fim − cota_ini) / comp_real_m × 100`, rampa máxima, curva vertical (não, côncava, convexa).

**Já existe (migration `0205`):** `eixo_greide_piv`, `eixo_perfil`, as funções `cadastro_carregar_perfil` e `cadastro_greide_celula`, o gatilho que deriva os campos do PIV, o gatilho que marca o perfil como desatualizado e o módulo puro `lib/domain/cadastro/greide.ts`. Ainda não há tela. Particularidades do que foi construído:

- A medida de `km_piv` e de `eixo_perfil.km` é o **km SNV** (cadastro federal), decisão do dono. Como o km SNV recomeça a cada trecho, as duas tabelas têm a coluna `trecho_snv` e a chave é eixo, trecho SNV e km SNV (no perfil, também a fonte). A conversão com o km da concessão usa `cadastro_km_snv` e `cadastro_km_conc` (migration `0203`); a `0205` não repete essa regra. O PIV só aceita um trecho SNV que o eixo tem em `eixo_snv`; o km do PIV pode cair fora dos marcos existentes (projeto).
- Os campos derivados do PIV (`km_pcv`, `km_ptv`, `tipo_curva`, `valor_k`) são sempre refeitos pelo banco, mesmo que alguém os envie. K = comprimento / valor absoluto da diferença de rampas, sempre positivo; saída menor que entrada é curva convexa, maior é côncava. Sem curva (comprimento zero, rampa faltando ou rampas iguais), os quatro ficam vazios. Primeiro PIV sem rampa de entrada e último sem rampa de saída são aceitos; curva exige as duas.
- A regra de cálculo mora no banco (gatilho do PIV e função da célula). O módulo TypeScript é o espelho para a tela e roda os mesmos casos de referência; o teste de paridade confere que a suíte de acesso espera o mesmo texto (`lib/__tests__/cadastro_paridade_sql.test.ts`).
- `eixo_greide_piv`: leitura por cliente e concessão; escrita só do administrador do cliente (desde a `0206`, só pelas funções de gravar e remover). `eixo_perfil` é derivada: só a função grava.
- `cadastro_carregar_perfil(eixo)` só vale para eixo `PS`, `PC` ou `PD`. Grava um ponto por marco da rodovia e UF do eixo, com a cota da topografia de projeto quando o marco tem mais de uma fonte (`fonte_ref` guarda a de origem). O trecho e o km SNV de cada ponto vêm de `cadastro_km_snv`; marco sem cota, ou sem km SNV e trecho SNV, fica fora. Repetir troca os pontos da fonte `malha_cota` e limpa a marca de desatualizado.
- **(Substituído pela `0206`: ver o último item desta lista.)** Na `0205`, quando uma cota da malha era criada, alterada ou apagada, o perfil carregado da mesma rodovia (qualquer UF) ficava marcado como desatualizado até alguém carregar de novo.
- `cadastro_greide_celula(eixo, trecho_snv, km_snv_ini, km_snv_fim, comp_real_m, fonte)` devolve cota inicial e final, rampa média, rampa máxima e curva, a partir do perfil do trecho (interpolação em linha reta entre pontos vizinhos) e dos PIVs do mesmo trecho vigentes no cenário do eixo. A rampa máxima é a de maior valor absoluto entre os trechos do perfil que a célula toca, com o sinal dela. Célula que sai do alcance do perfil fica sem rampa. A curva da célula é a de maior sobreposição; sem curva, `nao`.
- **Limite de 200 m (decisão do dono, a mesma regra das cotas da malha):** dois pontos vizinhos do perfil a mais de 0,2 km um do outro não são ligados. Entre eles não há cota interpolada (num ponto do perfil a cota existe) e a célula que toca o intervalo fica sem rampa média e sem rampa máxima. Uma célula que cruza dois trechos SNV não é tratada por `cadastro_greide_celula`; desde a `0206`, `cadastro_greide_celulas` faz a divisão.
- **Perfil da rodovia, banco (migration `0206`; decisões do dono):**
  - A rampa não é digitada: o banco a calcula do km e da cota dos vizinhos do mesmo eixo, trecho SNV e cenário (`Δcota / (Δkm x 1000) x 100`, 4 casas). Primeiro ponto sem rampa de entrada, último sem a de saída. Inserir, alterar ou apagar um ponto recalcula os vizinhos. Os dados que já existiam foram recalculados; linha histórica não.
  - Só o administrador do cliente grava, e só por `cadastro_greide_gravar` (lote tudo ou nada, o mesmo para 1 ou 40 pontos) e `cadastro_greide_remover_ponto`; ambas exigem justificativa (aparada, mínimo 5 caracteres) e deixam uma linha não apagável em `auditoria`. Todos da concessão leem. Linha inválida recusa o lote inteiro e o erro diz a linha e o motivo.
  - O perfil do terreno é recarregado ao fim de cada comando que grava, altera ou apaga cota de marco, ou corrige a posição do marco, ou (desde a `0208`) inclui ou apaga marco, mesmo sem cota; o km da topografia é refeito junto (uma vez por comando, só das rodovias afetadas, só da concessão afetada); se a recarga falha, a gravação é desfeita. A marca `desatualizado` deixou de ser usada. Dois marcos no mesmo ponto (mesmo trecho e km SNV, comum na ponta do trecho) não bloqueiam a carga (decisão do dono): vale a cota do marco de menor km, os outros ficam fora do perfil e nenhum marco é alterado; `cadastro_perfil_marcos_fora(eixo)` lista os deixados de fora para a tela avisar.
  - A célula na emenda entre dois trechos SNV vem em duas linhas, uma por trecho (`cadastro_greide_celulas`).
  - Km do ponto fora do trecho é erro (na `0205` era aceito).
- **Perfil da rodovia, tela (`/cadastro/perfil`; decisões do dono):**
  - Uma tela, dois caminhos: a aba "Perfil da rodovia" do Cadastro Rodoviário (links "Eixos" e "Perfil da rodovia" no alto das duas páginas) e o item "Perfil da rodovia" do grupo Acervo do menu lateral. Todos os papéis do menu veem; só o administrador do cliente edita, e o botão e a action usam a mesma função (`podeAdministrar`). A leitura vale para o eixo principal (`PS`, `PC` ou `PD`); com mais de um, a tela pede para escolher.
  - A tela filtra por rodovia (quando o cliente tem mais de um eixo principal) e por intervalo de marcos ("Do marco km" e "Até o marco km", o km da concessão), no URL. O intervalo pode cruzar trechos SNV; a página lê só os trechos SNV que ele toca, em paralelo, converte cada ponto para o km do marco (interpolação linear entre marcos vizinhos do mesmo trecho, a regra de `cadastro_km_snv`) e corta no intervalo. Limite de 30 km por consulta (acima disso: "Escolha um intervalo de até 30 km."); sem filtro no URL, abre nos primeiros 10 km. O código do trecho SNV vira texto pequeno abaixo do filtro. Nunca a rodovia inteira. Os filtros de zona e de trecho homogêneo entram quando o cadastro deles existir; o filtro já está em grade que aceita mais dois campos.
  - **Terreno medido (desde a `0223`).** Onde a concessão tem superfície de terreno primitivo publicada, a linha do terreno vem dela (função `superficie_perfil_no_eixo`, uma amostra a cada 20 m, medida mais próxima a até 5 m do eixo), não da topografia por marco. Sem medida a até 5 m a linha se interrompe e a legenda avisa "sem medida a até 5 m do eixo"; a regra de 0,2 km não se aplica a esse terreno. A legenda diz a origem e a data do levantamento (a da superfície; sem ela, a dos arquivos só se todos os que deram cota têm a mesma data; senão "levantamento sem data"). Com esse terreno, o botão de baixar a planilha some, a tabela em resumo se chama "Terreno medido" e os avisos da topografia antiga (pontos por recalcular, marcos no mesmo ponto) não aparecem. Onde não há superfície publicada, vale o terreno antigo descrito abaixo. Se a leitura da superfície falha, a tela mostra o terreno antigo com o aviso "Terreno medido indisponível agora. Mostrando o terreno antigo."; se a leitura dá certo mas a superfície não tem medida em todo o intervalo, mostra o terreno antigo com a nota "A superfície medida não cobre este intervalo."
  - O desenho é SVG próprio (sem biblioteca): eixo horizontal em km do marco, vertical em cota (o rótulo diz "altitude elipsoidal" só quando o datum gravado nos pontos é `elipsoidal`; outro valor aparece como gravado). O terreno primitivo (topografia) é a base e fica sempre ligado: linha contínua `chart-teal` sobre área `chart-cyan` translúcida; sob ponte ou viaduto vai tracejado. O projeto a executar (o cenário `PLANEJADO` do greide) vai por cima, em `chart-iris` tracejado, ligado e desligado por uma caixa na legenda; é interpolado em linha reta entre os PIVs, sem extrapolar, e a linha não liga pontos de trechos SNV diferentes distantes mais de 0,2 km. O cenário `EXECUTADO`, o relevo estimado dos marcos e as abas Planejado e Executado saíram da tela. Entre as duas linhas, a faixa de corte (terreno acima do projeto) e a de aterro (terreno abaixo), com padrão além de cor, ligada e desligada por outra caixa ("Corte e aterro"); a tabela do terreno ganha as colunas Projeto (m), Diferença (m) e a leitura corte ou aterro quando há projeto na tela, com a cota em 2 casas (o CSV mantém o valor gravado). Ponte e viaduto usam `chart-plum`; passarela, `chart-saffron` com contorno tracejado; a legenda das obras fica acima do gráfico e a barra tem área de toque de 44 px. A largura do desenho segue a do contêiner (sem rolagem lateral), e todo texto do gráfico tem 12 px ou mais. Acima de cada barra de obra de arte vai "Nome · 120 m" (extensão do inventário); sem espaço, "Ponte · 120 m"; sem espaço ainda, nada, e o nome completo e a extensão ficam no título acessível. Na tabela do terreno, a linha sobre ponte ou viaduto mostra a etiqueta do tipo e o nome da obra. A aba "Obras de arte" (`/cadastro/obras-de-arte`, só leitura) lista rodovia, UF, tipo, nome, km inicial e final, extensão do inventário, comprimento entre os km e um aviso quando a diferença passa de 10 m ou de 10 % da extensão do inventário (o que for maior); a leitura é um `select` direto em `obra_arte`, pela RLS. Passar o mouse ou focar num ponto mostra km, cota, rampas e curva. A escala vertical é automática; o controle "Automático · 10x" força 10x, e a frase "Exagero vertical: ..." diz sempre o que está em uso (se o perfil não cabe a 10x, ela diz). No celular a dica diz "Toque num ponto"; no computador, "Passe o mouse ou foque". Tabelas do projeto a executar e do terreno servem de alternativa ao desenho. Estados: erro de leitura do intervalo, intervalo inválido (com a frase do motivo), sem terreno nem projeto no intervalo.
  - **Obras no perfil e na lista.** Toda barra de obra é identificável: se o nome não cabe sobre ela, aparece ao focar, passar o mouse ou tocar a barra (a barra é focável e tem `aria-label` com tipo, nome e extensão), e uma lista abaixo do gráfico traz tipo, nome, km inicial a final e extensão de todas as obras do trecho. Só de desenho: o terreno primitivo (topografia) não é mais cortado sob ponte ou viaduto; esse trecho vai tracejado, com a nota "Sob ponte ou viaduto, o levantamento passou sobre a obra." (os dados não mudam). Em `/cadastro/obras-de-arte`, abaixo de `md` (768 px) cada obra é um cartão, sem rolagem lateral; de `md` para cima fica a tabela.
  - Edição do administrador: digitar um ponto (inclui ou altera) e colar da planilha (colunas km, cota e curva; tabulação ou `;`; vírgula ou ponto nos decimais; cabeçalho opcional). A conferência mostra o motivo de cada linha; uma linha errada trava o botão Gravar. Uma justificativa por gravação (5 a 500 caracteres). Se o banco recusa o lote, os motivos por linha aparecem na conferência. A edição grava no projeto a executar do trecho SNV escolhido (um seletor aparece quando o intervalo cruza mais de um trecho); depois de gravar, a tela relê o intervalo e mostra o que o banco devolveu (rampas recalculadas). Remover um ponto também pede justificativa.
  - **Fonte `topografia` (migration `0207`).** Cota do terreno do desenho do projeto, a cada 20 m e nos marcos, carregada pelo administrador do cliente com `cadastro_topografia_gravar` (antes, `cadastro_topografia_conferir` mostra o que entra). Entrada: norte, leste e cota em UTM SIRGAS 2000; o km sai da coordenada, na rodovia do eixo. Ponto a mais de 30 m do eixo do sistema (limite por parâmetro) fica fora e é listado. Pontos no mesmo km SNV, no mesmo lote, viram uma linha com a média das cotas. Desde a `0213` a carga não substitui mais nada: só acrescenta os pontos de km ainda não gravado (o ponto em km já gravado é descartado e contado como "já existente"), porque o terreno primitivo fica travado. Troca de eixo futura terá de reendereçar o primitivo sem regravar — ainda não implementado. A coordenada fica guardada; quando os marcos mudam, o km é refeito sozinho (a cota e a posição do ponto nunca mudam: o banco trava a linha) e o ponto que sai do limite, ou que perde uma colisão de km para outro mais perto do eixo, fica `desatualizado` no km antigo, sem ser apagado nem fundido. É uma segunda linha de terreno, ao lado da cota dos marcos: a tela a pede com `fonte = 'topografia'`.
  - **Ajustes da migration `0214`.** (1) Onde o ponto cai entre dois marcos de trechos SNV diferentes, o km SNV não fica mais sem resposta: o ponto leva o trecho e o km SNV do marco mais perto (pelo km da concessão), com a distância somada (marco de trás) ou descontada (marco da frente); no empate vale o de trás. No mesmo trecho segue a interpolação de antes. Se o marco mais perto não tem km SNV ou trecho e o outro tem os dois, vale o outro. (2) O rótulo da altitude das linhas da topografia passa de "ortométrica (Imbituba)" para "elipsoidal"; a cota não muda, só o texto do datum. A migration troca o rótulo dentro de uma transação, desliga a trava só para essa troca e a religa no fim, e grava uma linha de auditoria com o total de linhas trocadas.
  - **Carga da topografia por comando (sem tela).** `npm run topografia:landxml -- --tracado <tracado.xml> --superficie <tn.xml> [--superficie …] --projeto <uuid> --eixo <uuid> --admin <uuid do administrador> --justificativa "…" --referencia "<nome e hash>" [--datum …] [--data-levantamento AAAA-MM-DD] [--passo 20] [--limite 30] [--faixa 60] [--saida <pasta>] [--dry-run]`. O traçado (alinhamentos, fuso e hemisfério) vem de um LandXML e a cota, da superfície (TIN) de outros LandXML, lida em fluxo: só ficam na memória os triângulos a até `--faixa` metros do eixo, de uma superfície por vez (o índice de uma é solto antes de abrir a próxima; a memória de pico segue o maior arquivo, não a soma). Ponto coberto por mais de uma superfície (pontas que se sobrepõem) fica com a média das cotas delas, e o resumo informa quantos pontos ficaram em média. Todos os alinhamentos vão num lote só (no máximo 100000 pontos; a gravação só acrescenta os pontos de km ainda não gravado). A conexão vem só de `TOPOGRAFIA_DATABASE_URL` (dono do banco; o comando não usa `DATABASE_URL_ADMIN`); o comando age em nome do administrador de `--admin`, e o banco confere que ele é administrador do cliente do eixo. `--dry-run` só confere e escreve o relatório (`topografia-conferencia.csv` e resumo no terminal). **Em duas etapas** (arquivos grandes num servidor sem acesso ao banco; a gravação roda noutro lugar): `--extrair <pontos.json>` lê `--tracado` e `--superficie`, calcula os pontos e grava um JSON (versão 1: fuso, hemisfério, passo, faixa, alinhamentos, pontos `{n, e, cota}` e, por arquivo de origem, nome, sha256 e tamanho; sem banco, sem variável de conexão, sem `--projeto`/`--eixo`/`--admin`); depois `--pontos <pontos.json>` (no lugar de `--tracado`/`--superficie`; não combina com `--extrair`) valida o JSON, usa o fuso e o hemisfério dele (`--fuso`/`--hemisferio` que divergir é erro) e segue o caminho normal: conferir, relatório e gravar. **Trava de divergência** (`--max-fora`, padrão 5): se mais desse percentual dos pontos for recusado pelo banco (fora do limite do eixo ou sem trecho), o comando não grava e sai com código 3, mas escreve o relatório; com `--dry-run` só avisa. Vale para os dois caminhos. **Vários eixos:** `--eixo` pode repetir (`--eixo <uuid1> --eixo <uuid2>`, sem repetir o mesmo uuid, que é erro de uso), para um levantamento que cobre mais de um eixo (a mesma rodovia em dois estados, um trecho urbano num terceiro). O comando confere todos os eixos com todos os pontos e só depois atribui cada ponto ao eixo que o aceita mais perto (empate: o primeiro eixo da linha de comando); ponto que nenhum eixo aceita é recusado. A trava `--max-fora` vale sobre o total (recusados por todos os eixos ÷ total de pontos). Cada eixo é gravado só com os seus pontos, todos na mesma transação (ou todos gravam, ou nenhum); eixo que não recebeu ponto não é gravado (a topografia dele fica como está) e é avisado. Além do CSV, que ganha a coluna `eixo` (vazia se recusado), a pasta `--saida` recebe `topografia-resumo.json` (sempre, inclusive em `--dry-run` e quando a trava recusa): total, recusados, percentual, corte, `gravou`, por eixo pontos, km inicial e final, distância média e máxima e o retorno da gravação, e até 200 recusados. Cada chamada ao banco leva o lote inteiro (limite de 100000 pontos por chamada, da migration 0207). No relatório da carga por `--pontos`, a estaca é aproximada (ordem do ponto × passo), porque o JSON não guarda a estaca.
  - **Zona e trecho homogêneo (TH).** Vêm dos atributos `zona` e `th` de cada marco (`malha_marco.atributos`), lidos junto com o km SNV. Uma zona ou um TH é uma faixa contínua de marcos com o mesmo valor; a mesma zona se repete em várias faixas, e marco sem valor forma a própria faixa e não vira opção. A tela ganha dois seletores no filtro: "Zona" (Todas e só as zonas que existem) e "Trecho homogêneo" (Todos e cada TH com a faixa de km, filtrado pela zona escolhida). Escolher um TH preenche "Do marco km" e "Até o marco km" com a faixa dele (maior que 30 km, os primeiros 30 km, com aviso); escolher a zona só estreita a lista. Os dois valores vão no URL (`zona`, `th`); valor que não existe é ignorado, e `th` sem km abre na faixa do TH. Ao lado do "Trecho SNV", a tela mostra a zona e o TH do intervalo aberto. Na tabela de pontos do projeto, cota e rampas aparecem com 2 casas; o valor gravado, a edição e o CSV não mudam.
  - Marcos no mesmo ponto: quando existe `cadastro_perfil_marcos_fora`, o trecho aberto mostra um aviso informativo, uma linha por marco deixado de fora (km SNV, marco usado, marco de fora com a cota). Sem linhas, ou se a leitura falhar, não há aviso.

### 4.3 Seção transversal paramétrica

A lógica é a de submontagens e montagens de projeto de corredor: componentes com parâmetros, montados em uma seção-tipo e aplicados a um trecho de eixo.

**`secao_tipo`**: seção-tipo com versão. Seis famílias: pista simples; pista dupla (por pista); multifaixa sem canteiro; via marginal; alça ou ramo; seção sobre OAE.

**`secao_componente`**: componente da seção-tipo, em ordem do eixo para fora, por lado: faixa, faixa de segurança, acostamento, canteiro, barreira, sarjeta, talude. Guarda o valor padrão de cada parâmetro.

**`secao_aplicada`**: seção-tipo aplicada a um eixo, de `med_ini` a `med_fim`, com parâmetros sobrepostos, cenário e vigência.

Parâmetros (padrão na seção-tipo, sobreposição no trecho aplicado):

| Parâmetro | Tipo | Regra |
|---|---|---|
| `n_faixas` | inteiro, 1 a 6 | Gera as posições `F1` a `Fn` |
| `larg_faixa` | número ou lista | Um valor para todas ou um por faixa |
| `existe_fx_seg_int`, `larg_fx_seg_int` | sim/não, número | Faixa de segurança interna |
| `existe_ai`, `larg_ai`, `tipo_ai` | sim/não, número, lista | Acostamento interno |
| `existe_ae`, `larg_ae`, `tipo_ae` | sim/não, número, lista | Acostamento externo: pavimentado, não pavimentado |
| `existe_fx_seg_ext`, `larg_fx_seg_ext` | sim/não, número | Faixa de segurança externa, quando não há acostamento |
| `existe_fa`, `lado_fa`, `larg_fa` | sim/não, lista, número | Faixa adicional |
| `larg_canteiro`, `tipo_canteiro` | número, lista | Só em pista dupla, obrigatório: gramado, pavimentado, barreira rígida, defensa |
| `decliv_transversal_pct` | número | Abaulamento ou superelevação, por lado |
| `estrutura_tipo` | texto | Estrutura de camadas padrão de cada componente pavimentado |
| `incl_corte`, `incl_aterro` | razão H:V | Taludes |
| `alt_max_lance`, `larg_banqueta` | número | Banquetas em talude alto |
| `dispositivo_drenagem` | lista | Sarjeta, valeta, meio-fio, nenhum |

A validação dos parâmetros é um esquema `zod` em `lib/cadastro/schema.ts`. Os parâmetros ficam em `jsonb` validado na gravação.

**Componentes com geometria longitudinal** (início, tapers e fim com km exato):

| Tabela | Parâmetros | Gera |
|---|---|---|
| `faixa_adicional` | lado; `med_ini`; `comp_taper_entrada`; `comp_largura_plena`; `comp_taper_saida`; `larg_plena`; tipo (subida, ultrapassagem, 2+1); mantém acostamento e `larg_ae` no trecho | Posição `FA`, largura crescendo de 0 à plena no taper; ajuste do acostamento externo |
| `faixa_aux` | lado; tipo (desaceleração, aceleração, entrelaçamento); terminal (paralelo, taper direto); `med_ini`; `comp_taper`; `comp_faixa`; `larg` | Posição `FX`, ligada ao acesso ou à alça que serve |
| `acesso` | km; lado; tipo (propriedade, comercial, via municipal, posto, área de descanso); `larg_boca`; `raio_concordancia`; `comp_pavimentado`; faixas de desaceleração e aceleração; faixa central de conversão; situação (regular, irregular, a regularizar) | Eixo `AC` com pixels próprios |
| `ramo` | dispositivo; eixo de origem e de destino; `km_nariz_fisico` e `km_nariz_teorico` nos dois extremos; `n_faixas`; `larg_faixa`; faixas de segurança; `raio_minimo`; sobrelargura; superelevação máxima; tipo (direcional, semidirecional, laço, diamante) | Eixo `RA` com pixels próprios; área do nariz como pixel especial ligado à célula do eixo principal |
| `oae` | tipo (ponte, viaduto, passagem superior, passagem inferior, túnel); `med_ini`; `med_fim`; `larg_tabuleiro`; eixos atendidos | Células sobre OAE: tipo de pavimento "tabuleiro" |

**`secao_transversal`** (derivada): resultado resolvido de `secao_aplicada` mais os componentes. Uma linha por eixo, posição e intervalo, com largura no início e no fim do intervalo (largura linear por partes), existência, pavimentado, tipo de pavimento, cenário, vigência e a origem (seção aplicada ou componente). O cálculo é feito em `lib/domain/cadastro/` e gravado por uma action; a função SQL de regeneração lê esta tabela para cortar os pixels.

### 4.4 Grade

**`cadastro_celula`** (derivada):

| Coluna | Tipo | Significado |
|---|---|---|
| `eixo_id`, `trecho_snv`, `med_ini` | | Chave. `med_ini` em múltiplos de 0,020, salvo extremos e igualdades |
| `med_fim` | numeric(10,3) | |
| `comp_real_m` | numeric(8,2) | Comprimento medido no eixo |
| `km_conc_ini`, `km_conc_fim` | numeric(10,3) | Km da concessão calculado |
| `centro` | geometry(Point, 4326) | Centro da célula, com `latitude` e `longitude` como colunas geradas (padrão de `malha_marco`) |
| `trecho_homogeneo_id` | uuid | Segmento homogêneo vigente |
| `municipio`, `dispositivo_id` | | |

**`cadastro_pixel`** (derivada):

| Coluna | Tipo | Significado |
|---|---|---|
| `celula_id`, `posicao`, `cenario`, `vig_ini` | | Chave |
| `larg_m` | numeric(6,2) | Largura média da posição na célula |
| `comp_real_m` | numeric(8,2) | Herdado da célula |
| `area_m2` | numeric(10,2), gerada | `larg_m × comp_real_m` |
| `pavimentado` | boolean | Canteiro gramado e acostamento não pavimentado ficam fora das somas de pavimento |
| `tipo_pavimento` | text | Flexível, semirrígido, rígido, invertido, tabuleiro de OAE |
| `vig_fim` | date | |

Sem polígono, sem geometria. Volume esperado: 200 mil a 400 mil pixels por cenário para cerca de 500 km (estimativa grosseira).

### 4.5 Terrapleno

**`terrapleno`** (evento por eixo, lado e trecho):

| Coluna | Significado |
|---|---|
| `lado` | Esquerdo ou direito |
| `condicao` | Corte, aterro, seção mista, em nível, OAE |
| `altura_max_m`, `altura_media_m` | Altura do talude |
| `inclinacao`, `n_banquetas` | Geometria do talude |
| `dist_offset_m` | Distância do eixo à crista do corte ou ao pé do aterro |
| `area_planta_m2` | Projeção horizontal do talude |
| `area_face_m2` | Área inclinada da face (revestimento vegetal, roçada, proteção) |
| `material`, `protecao` | Solo ou rocha; grama, concreto projetado, tela |

Fora da primeira fase: áreas de seção de corte e aterro, volumes e ligação com contenção.

### 4.6 Ciclo de vida

**Visão de serviços** (`vw_servico_cadastro`): une `aplicacao_cbuq`, `fresagem_registro` e `conserva_registro` em uma forma só: tipo, fase, eixo, intervalo, posições, largura executada, camada, espessura aplicada ou fresada, data, empreiteira, período de medição, estado.

**`conserva_registro`**: lançamento de conserva rotineira.

| Coluna | Significado |
|---|---|
| `obra_id`, `empreiteira_id`, `periodo_medicao_id` | Contrato e medição já existentes |
| `tipo_servico` | Remendo, tapa-buraco, selagem de trincas (lista a fechar) |
| `eixo_id`, `med_ini`, `med_fim`, `km_conc_ini`, `km_conc_fim` | Local |
| `posicoes` | Lista de posições atingidas |
| `area_m2` ou `largura_exec_m` | O que foi executado; a fração por pixel é calculada |
| `esp_aplicada_cm` | |
| `dt_execucao` | |
| `estado` | `lancado`, `validado`, `rejeitado` |
| `validado_por`, `validado_em`, `motivo_rejeicao` | |

Gatilho de período aberto igual ao de `producao_etapa` e `aplicacao_cbuq`.

**`servico_pixel`** (derivada): serviço × pixel com `fracao` (0 a 1). Só serviços validados entram.

**`cadastro_estrutura`** (derivada): estrutura vigente por pixel e camada: material, espessura, data de execução, `fonte` (projeto, sondagem, poço, serviço), `confiabilidade`.

### 4.7 Obras previstas

Obra prevista **não ganha tabela nova**. É `obra` + `obra_faixa` + o catálogo de tipos (`lib/domain/malha/tipos_obra.ts`). O cadastro gera a partir delas o cenário `PLANEJADO`:

- **Duplicação:** o eixo `PS` continua `EXISTENTE`. Em `PLANEJADO` vira `PC` ou `PD`, nasce o eixo da pista nova (lado em `obra.lado_pista_nova`), com greide de projeto, e o canteiro passa a ser obrigatório.
- **Terceira faixa ou acostamento:** não cria eixo. Gera seção em `PLANEJADO` com a posição `FA` ou `AE`.
- **Marginal, acesso ou dispositivo:** cria eixos em `PLANEJADO`, amarrados ao eixo principal.
- **Obra concluída:** o as built entra como `EXECUTADO`; a vigência do `EXISTENTE` anterior é encerrada na data de abertura ao tráfego.

### 4.8 Superfície topográfica inteira

A topografia deixa de ser só uma linha por km no eixo: a superfície inteira do levantamento fica no banco, em blocos de 100 m x 100 m (`superficie_bloco`), e a leitura monta o terreno em qualquer corte. A superfície **não tem eixo nem km**: troca de eixo não toca nela. Visão geral: o registro e a gravação estão na migration `0215`, o teto de pontos na `0216` e a leitura da cota no ponto e da seção no km na `0218`; o comando de carga (medida e carga dos pontos) é `npm run superficie:carga`. O relevo de 1 m (ladrilhos) ainda não existe. A tela de consulta existe (só leitura, sem mostrar o terreno): `/admin/superficies`, descrita no item "Tela de consulta" abaixo. O passo a passo da primeira carga está na seção 4.8.1, depois dos itens abaixo.

- **Tipos.** `primitivo` (terreno original; um só vigente por concessão, nasce publicado e continua recebendo arquivos), `projeto` e `executado` (uma linha por versão; nascem em carga e só publicam depois que todos os arquivos estão completos).
- **Fuso.** A superfície guarda um único fuso UTM SIRGAS 2000 de destino. Arquivo de outro fuso não é recusado: a conversão fica registrada (`origem_srid` e `destino_srid`) e os blocos guardam sempre coordenadas no fuso da superfície. Datum vertical diferente é recusado.
- **Medidas no mesmo lugar.** Nada é fundido. Cada arquivo guarda a data do levantamento; a leitura da cota no ponto escolhe a medida **mais próxima do ponto pedido** (a data do levantamento só desempata distância exatamente igual) e informa quantas medidas há no mesmo lugar e a menor e a maior cota; a seção no km devolve todas as medidas da faixa.
- **Visibilidade.** Quem lê só enxerga arquivo com carga completa e conferida. O administrador do cliente enxerga a lista de arquivos em carga para retomar, nunca os blocos deles.
- **O que o banco confere ao concluir (e o que não).** `superficie_arquivo_concluir` confere só o que está no banco: de `blocos` para `ladrilhos`, que os pontos gravados sejam iguais aos esperados; de `ladrilhos` para `completo`, que `ladrilhos_esperados` do resumo seja igual aos ladrilhos gravados. Ele **não** alcança o armazenamento: quem confere o objeto (tamanho e resumo sha256 do original comprimido) é o comando de carga. Desde a migration `0221` (decisão do dono de 2026-12-24) o banco **exige o aviso** dessa conferência: depois do HEAD que bate, o comando chama `superficie_arquivo_objeto_confirmar(arquivo, tamanho, sha256 do gzip)`, que compara os dois valores com o que a linha do arquivo guarda (diferente: 23514, nada gravado; igual: grava `objeto_conferido_em` e, na primeira vez, o evento `superficie_arquivo_objeto_conferido` em `auditoria`) e só quem abriu o arquivo confirma (os outros recebem o 42501 de "arquivo que não existe"). `superficie_arquivo_concluir` recusa com 23514 (nas duas etapas, depois das conferências de sempre) o arquivo sem esse carimbo. **Limite que continua:** é um lembrete que evita esquecimento e chamada direta por engano; quem declara de propósito o tamanho e o resumo certos sem ter conferido o objeto passa, e o banco não tem como saber. Arquivo já `completo` não é afetado; arquivo registrado antes da `0221` e ainda em andamento fica sem carimbo e precisa de uma nova rodada do comando (a retomada confirma e conclui).
- **Carga.** Registrar o arquivo, gravar os blocos em lotes numerados (o lote reenviado só passa se cada bloco já estiver gravado com o mesmo conteúdo; lote que passaria dos pontos esperados é recusado), conferir que todos os pontos esperados chegaram, gravar os ladrilhos (fatia seguinte) e concluir. Cada passo grava um evento em `auditoria`. Detalhes de tabelas, travas e funções: `docs/banco.md`, seção "Superfície topográfica inteira, fatia 1".
- **Teto de pontos e quem envia (migration `0216`).** Cada cliente tem um teto de pontos por arquivo e outro por cliente; sem configuração valem 5 000 000 por arquivo e 150 000 000 por cliente. Só o administrador da plataforma muda o teto (`superficie_limite_definir`; administrador do cliente não muda). Ao registrar um arquivo novo, o banco recusa (23514) o arquivo com mais pontos que o teto por arquivo e o arquivo que faria a soma do cliente passar do teto por cliente. A soma conta os pontos esperados de todos os arquivos (também os ainda em carga) do cliente, em todas as concessões dele, **inclusive os de superfície anulada**: superfície anulada continua guardada (os blocos dela ficam travados contra apagar), então anular não libera espaço. A recusa por teto do cliente não diz quanto o cliente já guarda (só os pontos do arquivo e o teto). Cada mudança de teto grava uma linha de auditoria com os valores antigos e novos, e o cliente não lê a coluna `atualizado_por`. Registrar de novo o mesmo arquivo não conta duas vezes e não é recusado. Só quem abriu o arquivo envia os lotes dele: outro administrador do mesmo cliente recebe a mesma recusa de "arquivo que não existe".
- **Codec do bloco (fatia 2, só código).** `app/lib/domain/superficie/` monta e lê os bytes do bloco (`quantizar`, `chaveDoBloco`, `agruparEmBlocos`, `montarBloco`, `lerBloco`) e espelha a regra do ponto mais próximo (`maisProximo`). Metros viram 0,1 mm com arredondamento da metade para longe do zero, antes de dividir em blocos: o ponto na borda de 100 m cai em um bloco só. A referência do formato é `fn_superficie_validar_bloco`; um bloco fixo em hexadecimal vale no teste TypeScript e no caso C1193 da suíte de acesso, com teste que compara os dois textos.
- **Medida de tamanho (fatia 3, só comando).** `npm run superficie:carga -- --arquivo <levantamento.xml> --dry-run [--fuso 24 --hemisferio S] [--fuso-destino <n>] [--datum <texto>]` lê um LandXML em fluxo (uma `<Surface>` por vez na memória, todo ponto e toda face visível, sem filtro de faixa) e escreve o relatório: tamanho e sha256 do arquivo, fuso de origem e de destino, pontos e faces (invisíveis, sem ponto e inválidas), blocos de 100 m (partes, pontos por bloco, blocos acima de 250 000), bytes de bloco (440 por parte de bloco mais 12 por ponto; um bloco com mais de 250 000 pontos tem várias partes), repetição de pontos dentro de cada `<Surface>` (mesma posição de 0,1 mm e mesma célula de 1 cm, com o intervalo de cota) e ladrilhos de 128 m tocados pelas faces (limite superior; a face cuja caixa passa de 10 000 ladrilhos não é percorrida, para um vértice distante não travar a medida, e entra na linha "faces fora do limite de ladrilhos"). Não abre banco nem S3 e não grava nada. Saída 0 (medido), 1 (arquivo não lido, incompleto ou cortado), 2 (uso) e 3 (algum ponto inválido: não numérico, fora dos blocos 0 a 200 000, cota fora de 214 km ou, quando o `--fuso` e o `--hemisferio` vêm na linha, coordenada fora da faixa do fuso). Fuso de origem diferente do de destino só é avisado e o relatório conta os blocos nas coordenadas do arquivo.
- **Carga dos pontos (fatia 4, só comando).** `npm run superficie:carga -- --arquivo <levantamento.xml> --superficie <uuid> --admin <uuid do administrador> --datum "<texto>" --fuso <n> --hemisferio S|N --dt-levantamento AAAA-MM-DD [--max-pontos <n>]` (sem `--dry-run`; `--fuso` vai de 18 a 25 no hemisfério S e de 18 a 22 no N). `--dt-levantamento` (data do levantamento) é obrigatório na carga, porque, entre medidas coincidentes, a leitura escolhe a mais próxima do ponto pedido e a data só desempata distância exatamente igual: data ausente, fora do formato ou no futuro dá saída 2, antes de registrar ou enviar. Com `--dry-run` ele é opcional; se vier, é validado igual e sai no relatório. Variáveis: `TOPOGRAFIA_DATABASE_URL` (conexão do dono do banco, a mesma da topografia) e `STORAGE_S3_*` (o mesmo armazenamento das fotos e anexos); nenhuma variável nova. Um arquivo por vez. O comando: (1) lê o arquivo em fluxo, calculando o sha256 do original e comprimindo em gzip para um arquivo temporário na mesma passada; se o arquivo termina antes de fechar a `<Surface>` ou o `</LandXML>` (cópia interrompida), o comando sai com 1 e a mensagem "arquivo incompleto ou cortado", antes de abrir o banco ou registrar qualquer coisa (nada fica no banco); erro de disco ao gravar o gzip temporário também sai com 1, com mensagem própria; (2) recusa o arquivo se algum ponto for inválido (saída 3, nada gravado): não numérico, fora dos blocos 0 a 200 000, cota fora de 214 km ou coordenada fora da faixa que a leitura da `0218` aceita (leste de 100 000 a 900 000 m; norte de 6 000 000 a 10 000 000 m no hemisfério S e de 0 a 1 200 000 m no N), porque ponto fora dela seria gravado, travado e nunca lido; (3) registra o arquivo (`superficie_arquivo_registrar`); se o banco já o tem completo, escreve "já carregado" e sai com 0 sem enviar nada; (4) confere o original no armazenamento (HEAD com `x-amz-checksum-mode: ENABLED`: tamanho E resumo `x-amz-checksum-sha256`) e, se o objeto não existe, envia o `.gz`, privado, na chave que o banco aceita (`superficies/<cliente>/<superficie>/<sha256 do original>.xml.gz`, uma pasta por cliente), com `x-amz-checksum-sha256` (base64 do sha256 do gzip) e `If-None-Match: *`, e confere de novo tamanho e resumo; objeto que já existe nunca é sobrescrito: com tamanho ou resumo diferente, ou sem resumo no HEAD, o comando sai com 1 sem gravar bloco; (4b) **avisa o banco** (`superficie_arquivo_objeto_confirmar`, migration `0221`) de que o original foi conferido, sempre depois do HEAD que bate e antes do primeiro lote, na carga nova, na retomada e no caminho `--concluir-sem-relevo` (o banco compara tamanho e resumo e grava o carimbo; recusa com 23514 se não baterem; só quem abriu o arquivo confirma, então a retomada usa o mesmo `--admin`); (5) grava os blocos de 100 m em lotes de até 64 blocos e 8 MiB, numerados 0, 1, 2…, cada lote numa transação; (6) conclui a fase de blocos (o banco exige o carimbo do passo 4b); (7) antes de enviar, se o total atual do banco mais os bytes de bloco deste arquivo passar de 2 GiB, escreve uma linha "Alerta" (a carga segue; só avisa); no fim escreve a linha de medida (pontos, blocos, MB de blocos, ladrilhos, MB de ladrilhos, total no banco e percentual do teto de 2 GiB). Todas as `<Surface>` do arquivo entram juntas, porque o bloco de um arquivo é único por posição. **Retomada:** rodar o mesmo comando de novo continua do lote que o banco já tem; o envio ao armazenamento só acontece se o objeto faltar; objeto existente é só conferido (tamanho e resumo). O `--admin` da retomada tem de ser o mesmo do primeiro envio (migration `0216`: só quem abriu o arquivo envia os lotes dele; outro recebe 42501 e o comando explica). O `--dt-levantamento` da retomada também tem de ser o gravado na primeira vez: data diferente dá saída 2, mostrando as duas datas, e nada é alterado (a data gravada não muda nunca). Arquivo registrado e abandonado fica na fase `blocos`, conta no teto de pontos do cliente e só termina com a retomada. **Repetições:** até 3, com espera de 1, 4 e 16 segundos, só para erro de rede e SQLSTATE 40001 ou 57014; qualquer outro erro para o comando com o SQLSTATE e o texto do banco. **Teto de pontos** (23514 ao registrar, migration `0216`): o comando mostra o texto do banco e lembra que só o administrador da plataforma muda o teto. **Fuso:** o projeto não tem conversão entre fusos UTM, então o comando recusa (saída 2, antes de gravar) arquivo em fuso diferente do da superfície; não use `--fuso-destino` diferente de `--fuso`. **Fase em que o arquivo fica:** depois dos blocos o arquivo fica na fase `ladrilhos`, porque o relevo de 1 m vem em fatia posterior. Nessa fase só o administrador do cliente o vê na lista de arquivos (em `superficie_resumo`, em `arquivos_em_carga` e `bytes_blocos_em_carga`); leitor nenhum enxerga os blocos dele, e `blocos` e `pontos` do resumo só contam arquivo `completo`. `--projeto` e `--justificativa` são aceitos e ignorados (o comando avisa na saída de erro). **Códigos de saída:** 0 a 5, mais 130 e 143 nos sinais; o que significa cada um, o que fazer e o que já ficou gravado estão na tabela da seção 4.8.1. Atenção a duas saídas: na **5** e na **1 por objeto divergente** o arquivo JÁ está registrado no banco e conta no teto de pontos do cliente; só os blocos não foram gravados. Se o gzip de agora difere do que o banco guardou na primeira vez (outra versão do zlib), a retomada confere e usa o objeto já guardado, sem regravar; se ele sumiu, sai com 1. **Arquivo já completo:** o comando também confere o objeto no armazenamento antes de sair com 0; objeto ausente ou divergente dá 1 (nessa rodada o comando não chama a confirmação: o banco não pede carimbo de arquivo completo). **Teto de leitura:** a leitura aborta (saída 1, antes de montar blocos ou abrir o banco) quando passa de 5.000.000 pontos, o padrão do banco; o banco é quem manda, e se o administrador da plataforma subiu o limite do cliente, `--max-pontos <n>` sobe a constante local. **Repetições do armazenamento:** HTTP 429 e 5xx entram na mesma regra de 3 repetições (1, 4 e 16 s). **Entradas:** `--superficie` e `--admin` são validados e passados para minúsculas; caracteres de controle (inclui ESC) saem de todo texto de usuário ou de arquivo antes de ir ao terminal. **Sinais:** SIGINT e SIGTERM apagam a pasta temporária e saem com 130 e 143. **Última linha da saída:** na carga que termina os blocos, `ESTADO: blocos gravados; arquivo ainda não visível (falta o relevo).` (código 0, ou 4 depois do teto); quando o arquivo já está completo, `ESTADO: completo.`; em falha não há linha de estado. Se a medida final do banco falhar com tudo já gravado, o comando avisa e segue com o código que a carga merece. Carga real em banco de desenvolvimento ou produção só com ordem do responsável pelo banco.
- **Concluir sem o relevo (`--concluir-sem-relevo`, só carga real, só terreno primitivo).** Decisão do dono de 2026-12-23 (restrita ao terreno primitivo em 2026-12-24): o primeiro arquivo real pode ser concluído sem o relevo de 1 m, para ler cota e seção já. Com a opção, depois de conferir o original no armazenamento (tamanho e resumo, obrigatório) e de gravar os blocos, o comando chama `superficie_arquivo_concluir` mais uma vez, na fase `ladrilhos`, com `{"ladrilhos_esperados": 0, "sem_relevo": true}`; o arquivo vira `completo` e o leitor passa a ver os blocos (as políticas de leitura só pedem `fase = 'completo'`). Na retomada, arquivo parado na fase `ladrilhos` com zero ladrilhos também conclui; arquivo com ladrilho já gravado é recusado (saída 1, nada é apagado nem concluído). Com `--dry-run` é erro de uso (saída 2). **Só para terreno primitivo:** o comando lê `superficie.tipo` na consulta que já faz antes de registrar (`contexto`, sem migration); em superfície de projeto ou de executado recusa com saída 2, antes de registrar o arquivo e de enviar o original, sem gravar nada. O motivo: nesses tipos o relevo não poderia ser gerado depois sem mudar o banco. Escolhi o código 2 porque a recusa é de combinação de opção com a superfície (como o fuso diferente), antes de qualquer gravação; o 1 fica para erro de arquivo, banco e armazenamento. A última linha da saída é `ESTADO: completo (sem relevo).`; o resumo diz que o relevo vai precisar de um passo próprio mais tarde. Rodar de novo o mesmo comando sai com 0 e `ESTADO: completo.`, sem mudar nada. Sem a opção nada muda: o arquivo continua parando na fase `ladrilhos`. **O que o banco permite para dar relevo depois (para a fatia do relevo, não implementado aqui):** o gatilho `fn_superficie_arquivo_trava` admite a volta de `completo` para `ladrilhos` (só essa), mas nenhuma função faz essa reabertura (`superficie_arquivo_concluir` recusa arquivo completo com 23514) e nenhuma função grava ladrilho (a `0215` deixa isso para outra fatia); a fatia do relevo precisa de migration nova para reabrir e para gravar ladrilhos. Enquanto o arquivo estiver reaberto, os blocos somem para o leitor, e concluir de novo exige `ladrilhos_esperados` igual aos ladrilhos gravados; ladrilho com `arquivo_id` nulo vazaria para o leitor, então nunca gravar assim antes de o arquivo estar completo.
- **Leitura (fatia 5, migration `0218`).** Duas funções leem os blocos direto no banco, sem tabela nova e sem índice novo. `superficie_cota_no_ponto(superficie, norte, leste, raio_m = 5)` devolve uma linha: `achou`, `cota_m`, `norte_m` e `leste_m` da medida, `distancia_m`, `n_no_lugar` (medidas a 1 cm ou menos da escolhida, ela incluída), `cota_min_m`, `cota_max_m`, `arquivo_id`, `datum_vertical`, `dt_levantamento` e `versao`. O raio vai de 0 a 5 m, limite incluído; sem medida no raio vem `achou = false` e os campos da medida nulos (datum e versão continuam). Vale a medida mais próxima; empate de distância: levantamento mais recente (sem data perde), depois o arquivo criado depois, depois a posição (bloco, arquivo, parte, ponto). Nada é calculado: sem média, sem interpolação. `superficie_secao_no_km(superficie, eixo, trecho_snv, km_snv, esquerda_m, direita_m, faixa_m = 1)` devolve as medidas numa faixa de `faixa_m` (0,1 a 5 m) para cada lado da perpendicular ao eixo no km: `distancia_eixo_m` (negativa à esquerda, no sentido do km crescente), `afastamento_m` (módulo da distância ao longo do eixo), `cota_m`, `norte_m`, `leste_m` e `arquivo_id`, em ordem de distância, afastamento, cota e arquivo. `esquerda_m` e `direita_m` vão de 0 a 500 m e, nulos, valem 500. Só vale o eixo principal (PS, PC ou PD; outro tipo dá 23514) e o eixo precisa ser da concessão da superfície. Dois tetos, os dois com 54000 "Estreite a faixa": 50 000 pontos na saída e 400 000 pontos de trabalho (os pontos das células candidatas, somados pelo índice do bloco antes de ler qualquer ponto; medido cerca de 4 µs por ponto candidato, 4 arquivos de 250 000 pontos no bloco do eixo = 0,8 s, logo pior caso de cerca de 1,6 s). Terreno muito denso pode bater no segundo; estreitar a faixa resolve. **A cota no ponto também tem teto de trabalho (migration `0220`):** soma, pelo índice do bloco, os pontos das células que tocam o raio (mais 1 cm) e, acima de 400 000, recusa com 54000 "A cota no ponto passa de 400000 pontos de trabalho. Reduza o raio." antes de ler qualquer ponto; abaixo disso o resultado é o mesmo de antes. A mensagem é a mesma nos dois tetos ("A seção passa de 50000 pontos. Estreite a faixa."): quem recebe poucos pontos pode ter batido no de trabalho. O padrão de 500 m por lado fica: a seção devolve toda a largura medida, e 500 m é o teto de cada lado. A seção devolve todas as medidas da faixa e não escolhe uma por lugar. Só arquivo com `fase = 'completo'` e da mesma superfície do bloco é lido. **Com o comando de carga desta versão nenhum arquivo chega a `completo`** (falta o relevo de 1 m): até lá as duas funções não devolvem dado de carga real (`achou = false` na cota no ponto e zero linhas na seção). Km dentro do eixo mas sem ponto no traçado (eixo vazio) dá 22023 "O eixo não tem ponto neste km."; eixo de outro cliente dá 42501 "Eixo fora da sua concessão." Administrador da plataforma que não é membro do cliente, sem assumir o cliente, recebe o 42501 da superfície fora do alcance. Acesso: `security definer` com `search_path` fixo e a mesma regra de leitura de `superficie` (`fn_superficie_contexto`); outro cliente, concessão fora do alcance, superfície anulada ou em carga (para quem não é administrador) e superfície que não existe dão o mesmo 42501. `anon` não executa. Coordenada ou parâmetro fora da faixa dá 22023. A suíte de acesso cobre os casos C1220 a C1239; o caso C1235 compara 1 000 consultas com `maisProximo` (`app/lib/domain/superficie/__tests__/leitura_paridade_sql.test.ts`). Medido no contêiner local, com 506 blocos de 3 500 pontos (1,77 milhão de pontos, blocos repetidos): cota no ponto de 1 a 10 ms; seção de 150 m de 7 a 27 ms e seção de 1 000 m (padrão) de 32 ms; pior caso sem estourar o teto de trabalho, 0,8 s. As duas funções usam `set jit to off`: sem isso o JIT gastava cerca de 500 ms por chamada. A leitura no sistema vive em `app/lib/cadastro/superficie/queries.ts` (`cotaNoPonto`, `secaoNoKm`).
- **Tela de consulta e descarte (`/admin/superficies`).** Decisão do dono de 2026-12-25: o administrador vê, sem depender de comando, as superfícies da concessão (a anulada também, marcada como anulada), os arquivos carregados, os pontos e o uso do teto, e descarta o arquivo com carga parada. Só entra quem a função compartilhada `podeAdministrar` aceita (administrador do cliente ou da plataforma, a mesma regra das outras telas de administração); item "Superfícies topográficas" no grupo Implantação do menu e linha na matriz de `/admin/permissoes`. A concessão vem de `?concessao=` (com uma só, abre direto). A leitura usa o cliente de dados do usuário (RLS) e `superficie_resumo`; a única escrita é o descarte (abaixo). **Cartões:** número de superfícies (as anuladas contam), pontos gravados do cliente (todos os arquivos que o banco deixa ver, de qualquer concessão do cliente, de superfície anulada ou não), uso do teto (pontos esperados ÷ teto de pontos do cliente; sem linha em `superficie_limite` vale o padrão de 5 000 000 por arquivo e 150 000 000 por cliente, e a tela diz que é o padrão) e espaço dos blocos (soma de `bytes_blocos` e `bytes_blocos_em_carga` do resumo, só desta concessão, sem as superfícies anuladas: `superficie_resumo` recusa a anulada). **Tabela:** nome, tipo (terreno primitivo, projeto, executado), versão, estado (em carga, publicada, anulada; a anulada traz embaixo da linha quando foi anulada, por quem e o motivo, que a migration `0222` deixa o administrador ler), data do levantamento, altitude (o datum vertical), fuso (ex.: 24 S), arquivos completos, arquivos em carga e pontos gravados. Cada linha abre a lista de arquivos: nome, data do levantamento, fase em palavras simples (enviando pontos; pontos gravados, falta o relevo; completo), pontos gravados de esperados, blocos, quem abriu e quando, e se o original foi conferido no armazenamento e quando (`objeto_conferido_em`, migration `0221`; "Não conferido" quando vazio). Sem superfície, a tela explica que a carga é feita por comando pelo operador técnico. **Superfície anulada (migration `0222`).** O administrador do cliente lê a superfície anulada e os arquivos dela, nas concessões que alcança; o uso do teto, que o banco calcula com os arquivos de superfície anulada também, passa a bater com o que a tela soma (não há mais diferença a avisar). Operador, gestor, leitor e outros clientes continuam sem ver a anulada, e os blocos e ladrilhos dela seguem invisíveis para todos. **Descarte na tela:** cada arquivo que não está completo traz o botão "Descartar" (arquivo completo não traz). O diálogo diz o efeito (os pontos gravados saem do banco e do teto; o arquivo pode ser enviado de novo; o original guardado no armazenamento não é apagado; fica registrado na auditoria) e exige a justificativa de 5 a 500 caracteres, conferida no navegador e no servidor. A ação chama `superficie_arquivo_descartar` com o cliente de dados do usuário logado (a regra é a do banco: administrador do cliente, arquivo nunca concluído, freio de 15 minutos para quem não abriu o arquivo). Recusa por regra (23514) aparece com a frase do banco, que diz a partir de quando o descarte vale; sem permissão (42501) aparece como falta de permissão; outro erro vira uma frase geral e fica no registro do servidor. Depois do descarte a lista atualiza. O botão e a ação usam a mesma função de permissão (`podeAdministrar`). **O que a tela não mostra:** o terreno em si, e o espaço dos blocos das superfícies anuladas. Sem botão de carga nem de publicação. Código: `app/app/(admin)/admin/superficies/` e `app/lib/admin/superficie/`.
- **Medir arquivo na tela (`/admin/superficies`).** Decisão do dono: o administrador do cliente (a mesma `podeAdministrarCliente` do botão Descartar) escolhe **um** arquivo `.xml` do computador e vê, em palavras simples, o que o `--dry-run` do comando mostra: nome e tamanho, pontos (e inválidos), faixa de norte, leste e cota, resumo SHA-256 do original, blocos de 100 m, partes e lotes de envio, e se cabe no teto de pontos por arquivo e no que resta do teto do cliente (os tetos são os que a tela já lê). **Onde roda:** no navegador de quem envia, num Web Worker, lendo o arquivo em fluxo (`File.stream()`, pedaço a pedaço; o leitor guarda uma `<Surface>` por vez). **Nada é gravado e nada é enviado**: nenhuma action, nenhuma chamada de rede com o conteúdo do arquivo. Reaproveita o núcleo do comando (`lerSuperficiePontos`, `quantizar`, `chaveDoBloco`, `foraDoBloco`, `partirEmLotes`, `Sha256`); o teste confere o resultado contra o relatório do `--dry-run` do comando para o mesmo arquivo. **Limites:** 600 MB (recusa antes de ler); arquivo vazio, cortado no meio (sem `</LandXML>`) ou que não é LandXML (sem `<LandXML` nos primeiros 64 KB) é recusado com frase clara; acima do teto de pontos por arquivo a leitura para; ponto inválido ou arquivo que passa do que resta do teto do cliente aparece como recusa da carga. Mostra progresso e deixa cancelar (o cancelamento encerra o worker). **Só computador:** abaixo de 640 px (`sm` do Tailwind, o mesmo corte que a tabela da tela usa) o botão não aparece e a tela diz "use um computador". **Não faz:** não pede o fuso, então a faixa de coordenadas do fuso não é conferida (a carga confere); não conta repetição de pontos nem ladrilhos (isso fica no `--dry-run`). Código: `MedirArquivo.tsx` na pasta da tela; `medir.ts` e `medir.worker.ts` em `app/lib/admin/superficie/`.
- **Arquivo com carga parada: como descartar (migration `0219`).** Quem: o administrador do cliente dono da superfície, em concessão em que escreve; não precisa ser quem abriu o arquivo. Chama `superficie_arquivo_descartar(arquivo, justificativa)` pelo serviço de dados ou pelo botão "Descartar" da tela `/admin/superficies` (a tela é a forma indicada), com o `arquivo_id` que `superficie_resumo` e a lista de arquivos mostram. Quando: só para arquivo que nunca foi concluído, isto é, em `blocos` ou em `ladrilhos` sem relevo gravado; arquivo `completo`, com `concluido_em` preenchido ou com ladrilho gravado é recusado (23514), e nesse caso a saída é anular a superfície. Superfície anulada não impede o descarte. **Freio de 15 minutos (migration `0220`):** quem NÃO abriu o arquivo só o descarta 15 minutos depois do último lote enviado (o carimbo mais recente entre o registro do arquivo e os blocos gravados; arquivo sem lote conta a partir do registro); antes disso recebe 23514 com a mensagem "tem envio recente (último lote em ...)" e a hora a partir da qual o descarte vale. Quem abriu o arquivo descarta quando quiser. Isso protege uma carga que ainda está rodando de ser apagada por outro administrador. Efeito: os blocos de pontos e a linha do arquivo saem do banco, o arquivo deixa de contar no teto de pontos do cliente e o MESMO arquivo (mesmo hash) pode ser registrado de novo, como arquivo novo, do início; a justificativa (5 a 500 caracteres) e as contagens ficam na auditoria (`superficie_arquivo_descartado`: quem, quando, hashes, chave do objeto, fase, blocos e pontos removidos). Se era o único arquivo parado que impedia publicar uma superfície de projeto ou executado, ela passa a poder ser publicada, desde que sobre ao menos um arquivo completo. **Limite:** o banco não apaga o objeto do arquivo no armazenamento (`superficies/<cliente>/<superficie>/<sha256 do original>.xml.gz`; a chave está na auditoria). Quem opera o armazenamento apaga esse objeto à mão, só se o arquivo não vai ser enviado de novo: se for enviado de novo, a carga reaproveita o objeto que já está lá (só confere tamanho e resumo).

#### 4.8.1 Primeira carga, passo a passo

Quem roda: o operador técnico, com ordem do responsável pelo banco. Carga real em banco de desenvolvimento ou produção só com essa ordem.

**Antes de começar**

1. Tenha o clone do repositório. Em `app/`, rode `npm ci`. O comando roda no terminal do operador, de dentro de `app/`. A imagem de ferramentas do servidor próprio não leva os scripts, e a imagem de produção também não.
2. Defina no terminal `TOPOGRAFIA_DATABASE_URL` (conexão do dono do banco) e as variáveis `STORAGE_S3_ENDPOINT`, `STORAGE_S3_BUCKET`, `STORAGE_S3_ACCESS_KEY_ID` e `STORAGE_S3_SECRET_ACCESS_KEY` (`STORAGE_S3_REGION` é opcional). O banco e o armazenamento precisam ser alcançáveis desta máquina. Sem alguma delas o comando sai com 2. Detalhe em `docs/configuracao.md`.
3. Separe dois uuids. O primeiro é o do administrador do cliente: o `id` dele na tabela `app_user`, com `is_tenant_admin` verdadeiro (é o valor de `--admin`). O segundo é o do projeto (concessão) que recebe a superfície.

**Passos**

1. Meça o arquivo, sem gravar nada: `npm run superficie:carga -- --arquivo <levantamento.xml> --dry-run`. Confira pontos, blocos e tamanho. Se o arquivo vier cortado ou com ponto inválido, o comando para aqui (saída 1 ou 3).
2. Registre a superfície como administrador do cliente. **CONFERIR (não executado nesta revisão):** o SQL abaixo segue a assinatura de `superficie_registrar` na migration `0215`, mas ninguém o rodou contra um banco para esta página.

   ```sql
   begin;
   select set_config('request.jwt.claims',
     '{"role":"authenticated","aud":"authenticated","sub":"<uuid do administrador>"}', true);
   set local role authenticated;
   select public.superficie_registrar('<uuid do projeto>', 'primitivo', 'Terreno primitivo',
     24, 'S', '<datum vertical>', 'AAAA-MM-DD', 'Primeira carga');
   commit;
   ```

   A resposta traz `superficie_id`, `versao`, `estado` e `srid`. Guarde o `superficie_id`. A justificativa tem de ter de 5 a 500 caracteres.
3. Carregue: `npm run superficie:carga -- --arquivo <levantamento.xml> --superficie <superficie_id> --admin <uuid do administrador> --datum "<texto>" --fuso <n> --hemisferio S|N --dt-levantamento AAAA-MM-DD`. Para ler cota e seção do primeiro arquivo sem esperar o relevo de 1 m, acrescente `--concluir-sem-relevo`: o arquivo fecha como `completo` e o leitor o enxerga, mas fica sem relevo até um passo próprio de uma fatia futura. A opção só vale em superfície de terreno primitivo (nas de projeto e de executado o comando sai com 2 sem gravar nada) e não combina com `--dry-run`.
4. Confira que a carga bate com a superfície: `--datum` igual ao datum vertical registrado; `--fuso` e `--hemisferio` iguais ao SRID da superfície (S: 31960 + fuso; N: 31954 + fuso); a data é a do levantamento. Fuso diferente dá saída 2, antes de gravar.
5. Leia a última linha da saída. `ESTADO: blocos gravados; arquivo ainda não visível (falta o relevo).` é o resultado esperado sem a opção: nenhum arquivo chega a `completo` com o comando atual. Com `--concluir-sem-relevo` a última linha é `ESTADO: completo (sem relevo).` e o arquivo já pode ser lido.

**O que fazer por código de saída**

| Código | Significado | O que fazer | O que já ficou gravado |
|---|---|---|---|
| 0 | Carga terminou, ou arquivo já completo | Nada. Leia a linha `ESTADO:` | Blocos gravados |
| 1 | Arquivo ilegível, incompleto ou cortado; erro de banco (inclui a recusa 42501 da confirmação do original, quando o `--admin` não é o de quem abriu o arquivo); erro de armazenamento; erro de disco na cópia temporária; objeto enviado diferente | Veja a mensagem. Arquivo cortado: copie o arquivo de novo. Disco: libere espaço ou aponte `TMPDIR`. Confirmação recusada por autoria: use o mesmo `--admin` do primeiro envio. Outros: rode de novo (retomada) | Arquivo cortado, ilegível ou disco: nada no banco. Objeto divergente: o arquivo JÁ está registrado e conta no teto de pontos; nenhum bloco |
| 2 | Uso errado: opção ou variável ausente, uuid inválido, fuso diferente do da superfície, `--dt-levantamento` diferente da gravada, `--concluir-sem-relevo` com `--dry-run` ou em superfície que não é terreno primitivo (projeto ou executado) | Corrija o comando. Na data, use a que a mensagem mostra como gravada. Nas superfícies de projeto e de executado, carregue sem `--concluir-sem-relevo` | Nada alterado |
| 3 | Ponto inválido: não numérico, bloco fora de 0 a 200 000, cota fora de 214 km, coordenada fora da faixa UTM da leitura | Corrija o arquivo ou o fuso e o hemisfério | Nada |
| 4 | A carga terminou, mas o total do banco passou de 2 GiB (teto de aviso do comando) | Fale com o responsável pelo banco antes da próxima carga | Blocos gravados |
| 5 | Objeto no armazenamento diferente do esperado, ou o banco recusou a confirmação do original (23514: tamanho ou resumo diferentes do registro) | Não sobrescreva. Fale com o responsável pelo banco | O arquivo JÁ está registrado e conta no teto de pontos; nenhum bloco |
| 130, 143 | Interrompido por SIGINT ou SIGTERM | Rode o mesmo comando de novo | O que os lotes já confirmados gravaram; a pasta temporária é apagada |

**Retomar.** Rode o mesmo comando de novo, com o mesmo `--admin` e a mesma `--dt-levantamento`. Ele continua do lote que o banco já tem e confere o original de novo (a confirmação repetida só atualiza o carimbo). Arquivo que ficou em andamento antes da migration `0221` não tem carimbo: esta rodada é a que o confirma e conclui.

**Desfazer.** Arquivo que nunca foi concluído (carga parada) pode ser descartado pelo administrador do cliente com `superficie_arquivo_descartar` (migration `0219`, item "Arquivo com carga parada" acima): os blocos saem e os pontos deixam de contar no teto. Arquivo concluído não é apagado pelo banco. Nesse caso o desfazer é anular a superfície, como administrador do cliente: `select public.superficie_anular('<uuid da superfície>', '<motivo, de 5 a 500 caracteres>');`, no mesmo molde de identidade do passo 2. **CONFERIR (não executado).** A superfície anulada não aceita mais arquivo. Os blocos e o objeto no armazenamento continuam lá, e os pontos continuam contando no teto do cliente. A limpeza só se faz à mão, com o responsável pelo banco.

**Subir o teto.** Só o administrador da plataforma muda o teto: `select public.superficie_limite_definir('<uuid do cliente>', 10000000, 300000000);` (pontos por arquivo e por cliente; o do cliente não pode ser menor que o do arquivo). **CONFERIR (não executado)** como o administrador da plataforma se identifica nesta instalação. Depois, use `--max-pontos` com o novo limite por arquivo.

## 5. O que já existe e o que o cadastro acrescenta

| Conceito | Já existe | O cadastro acrescenta |
|---|---|---|
| Referência por km | `malha_marco` (ponto por km da concessão, por rodovia e UF; leito coincidente em `rodovia_coincidente`, `km_coincidente`); funções `malha_linha`, `sondagem_ponto_por_km`, `sondagem_km_por_ponto` | Eixos por pista, marginal, alça, rotatória e acesso; linha com medida; conversão km concessão ↔ km SNV |
| SNV | Atributos `km_snv` e `trecho_snv` em `malha_marco.atributos` (`lib/domain/malha/campos.ts`) | Grade cortada em SNV; versão congelada; equivalência |
| Greide | `malha_cota` (cota por marco; fontes `mdt_anadem`, `topografia_projeto`); `malha_cota_no_km` | Greide por eixo: PIV e perfil a cada 10 m; `malha_cota` é a primeira fonte |
| Tipo de pista, acostamento, OAE | Atributos `pista_atual`, `pista_pos_per`, `acostamento_atual` (sim/não), `sobre_ponte` | Larguras, número de faixas, seção paramétrica, tabela de OAE |
| Segmento homogêneo | `trecho_homogeneo`, `trecho_homogeneo_faixa` | A célula aponta para o segmento vigente |
| Obra prevista | `obra`, `obra_faixa`, `tipos_obra.ts`, importação de KMZ do PER | Cenário `PLANEJADO` gerado das obras |
| Posição transversal | `trecho.pista` (`principal`, `marginal`, `alca_acesso`) e `trecho.faixa`; mesma lista de faixas em `saida_carga` e `descarga_carga`; constante `TRECHO_FAIXAS` em `lib/trecho/status.ts` | Lista renumerada (faixa 1 = interna); códigos de posição do cadastro |
| Serviço executado | `aplicacao_cbuq` e `fresagem_registro` (local pelo `trecho`), `descarga_carga` | Distribuição por pixel com fração; `conserva_registro` |
| Estrutura | `pavimento_dimensionamento` e `pavimento_camada` por trecho; `sondagem` e `sondagem_camada` por furo | Estrutura vigente por pixel e camada, com confiabilidade |
| Lançamento por contratada | `empreiteira`, `obra_empreiteira`, `periodo_medicao` por obra e empreiteira, travas de período fechado | Formulário de conserva com validação pela engenharia |
| Mapa e planilha | MapLibre; exportação e reimportação de planilha com prévia, diff e confirmação por hash (`lib/malha/reimport.ts`, `lib/domain/malha/planilha.ts`); importação de KMZ | Desenho em three.js; importação de larguras e perfil no mesmo padrão |

## 6. Regras de cálculo

1. **Largura por km.** A largura de cada posição ao longo do eixo sai da seção aplicada e dos componentes longitudinais, como função linear por partes da medida. O cálculo é puro, em `lib/domain/cadastro/`.
2. **Terceira faixa.** A largura no taper cresce linearmente de 0 à plena. A área da faixa inteira fecha exatamente com `larg_plena × (comp_largura_plena + (comp_taper_entrada + comp_taper_saida) / 2)`.
3. **Largura do pixel** = média da largura da posição ao longo da célula (integral da função dividida pelo comprimento). Em taper, a área fecha; a forma não.
4. **Área do pixel** = largura média × comprimento real, em coluna calculada. A área nunca é digitada.
5. **Área de uma seleção** = soma de `area_m2` dos pixels selecionados, por eixo, intervalo e posição, no cenário e na data escolhidos, só pixels pavimentados quando a pergunta é de pavimento. A extensão em faixa·km sai ao lado, por posição.
6. **Área de serviço** = soma de `area_m2 × fracao` de `servico_pixel`.
7. **Intervalo que corta célula.** Quando o intervalo pedido não cai em limite de célula (exemplo: km 100+030 a 100+170), o cálculo usa os eventos com km exato, não a grade. A grade daria 160 m em vez de 140 m.
8. **Comprimento.** O comprimento é medido no eixo. Em alças e rotatórias de raio pequeno, a faixa externa é mais longa que a interna; nesses eixos a área vem do **polígono sob demanda**, não de largura × comprimento.
9. **Nariz físico** é o limite entre a faixa `FX` do eixo principal e o eixo `RA`.
10. **Canteiro** é obrigatório em pista dupla e fica no eixo `PC`.
11. **Conversão de km.** km concessão ↔ km SNV por interpolação linear entre os dois marcos vizinhos do mesmo trecho SNV. Fora do alcance dos marcos, a conversão não devolve valor.
12. **Consistência de faixas.** Em cada célula, o número de faixas da seção = quantidade de pixels `F1` a `Fn` com largura maior que zero.

## 7. Regras de validação

Rodam na regeneração e na importação. Devolvem a lista de células reprovadas, com a regra e o valor. Os limites numéricos são **proposta, calibrar com o primeiro lote real**.

**A validação começa pelas regras de geometria impossível**, as que não dependem de tolerância calibrada (por exemplo as regras 1, 2, 3, 5, 9 e 11). As regras com limite numérico entram depois, quando houver lote real para calibrar.

| # | Regra | Condição |
|---|---|---|
| 1 | Canteiro obrigatório | Pista dupla exige largura de canteiro maior que zero e tipo de canteiro no eixo `PC` |
| 2 | Canteiro proibido | Pista simples exige largura de canteiro igual a zero |
| 3 | Par de pistas | Toda célula de eixo `PC` tem célula correspondente em eixo `PD` no mesmo km, e vice-versa |
| 4 | Fechamento da plataforma | Largura da plataforma = soma de faixas, acostamentos e, em pista dupla, canteiro e pista oposta; tolerância de 0,20 m (proposta, calibrar com o primeiro lote real) |
| 5 | Continuidade | Células consecutivas sem buraco nem sobreposição; soma dos comprimentos reais = extensão do eixo |
| 6 | Terceira faixa | Faixa adicional exige lado e largura; trecho contínuo menor que 200 m gera alerta (proposta, calibrar com o primeiro lote real) |
| 7 | OAE | Célula sobre OAE exige OAE existente, tipo de pavimento "tabuleiro" e larguras até a largura do tabuleiro |
| 8 | Marginais e alças | Ligação exige eixo existente, com km de amarração dentro da célula ou na vizinha |
| 9 | Vigência | Para a mesma chave e cenário, períodos de vigência não se sobrepõem |
| 10 | Greide | Rampa média entre −12% e +12%; salto de cota maior que 3 m entre células vizinhas gera alerta (proposta, calibrar com o primeiro lote real) |
| 11 | Número de faixas | Número de faixas da seção = pixels de faixa com largura maior que zero |
| 12 | Soma de áreas | Soma das áreas dos pixels = área calculada dos eventos, dentro de tolerância a definir (proposta, calibrar com o primeiro lote real) |

## 8. Fora da primeira fase

- Áreas de seção e volumes de corte e aterro; ligação com obras de contenção.
- GPR como fonte de estrutura.
- Projeto as built como fonte primária de geometria.
- Alinhamento horizontal (PI, raio, espiral, superelevação) em tabela própria.
- Condição medida por campanha (IRI, deflexão, trilha de roda, trincamento, atrito) na chave do pixel.
- Saída de dados para outro sistema de planejamento: retirada do escopo.
- Trecho piloto: a carga é da concessão inteira.
- Reclassificação das faixas gravadas obra a obra: a migração é direta.

## 9. Pontos abertos

Cada ponto é uma pergunta a fazer ao dono.

1. **Códigos da lista de faixas nas telas de obra.** Depois da troca, a lista de `trecho`, saída e descarga de carga fica com "Faixa 1, Faixa 2, Faixa 3, Acostamento, Canteiro central", ou passa a usar já os códigos do cadastro (`F1` a `F6`, acostamento interno e externo, faixa adicional)? (Nas telas de obra a lista nova já está em uso: `faixa_1`, `faixa_2`, `faixa_3`, `acostamento`, `central`, migration `0201`. A decisão sobre os códigos do cadastro continua aberta.)
2. **Faixa de segurança externa e faixa central de conversão** não têm código de posição na lista. Usam o código de acostamento com um tipo próprio, ou ganham código novo?
3. **Cobertura do LiDAR.** O levantamento inclui marginais, acessos e alças? Qual a data, a precisão altimétrica e o datum? Em que formato chega (planilha, nuvem, linhas)?
4. **Localização no formulário da contratada.** A contratada informa km da concessão, km SNV, placa ou coordenada do celular convertida pelo sistema?
5. **Prazo e responsável pela validação** dos lançamentos da contratada. Lançamento não validado entra na medição do mês?
6. **Acesso da contratada.** Hoje nenhum usuário é ligado a uma empreiteira. Quem lança a conserva: um usuário da contratada com papel próprio, ou a equipe da concessão em nome dela?
7. **Espaçamento máximo entre sondagens** para estender a estrutura de um furo a um trecho.
8. **Formato de troca** com o SGP contratado e com o modelo de relatório de monitoração da ANTT.
9. **Formato de troca com Civil 3D e BIM.** O documento de referência cita LandXML e IFC 4.3: **CONFERIR** na documentação. Qual entra primeiro?
10. **Leitura pelo QGIS.** O QGIS lê um arquivo baixado do aplicativo para o trecho pedido, ou um login de leitura direto no banco?
11. **Conserva fora de obra.** A conserva rotineira usa uma obra que represente o contrato de conserva, para reaproveitar a medição por obra e empreiteira?
12. **Tolerâncias** das regras 4, 6, 10 e 12 e o erro aceitável da conversão de km para célula de 20 m: calibrar com o primeiro lote real.
13. **Lista de tipos de conserva** (remendo, tapa-buraco, selagem de trincas e outros).
14. **Perfil do greide: célula que cruza dois trechos SNV.** Resolvido na `0206`: `cadastro_greide_celulas` devolve uma linha por trecho. Resta decidir como a grade da tela mostra as duas partes.
