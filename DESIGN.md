# DESIGN.md — Guia visual do PaviTrack.Studio

> Fonte dos valores: `app/app/globals.css` (variáveis e bloco `@theme`). Escopo: só tema claro, celular nas telas de campo, movimento sóbrio. Este arquivo é o resumo operacional para conferência de telas.

## Personalidade

A direção chama-se **Testemunho**. O sistema prova o que está dentro do pavimento; a tela se parece com a gaveta de testemunhos e com a folha de laboratório, não com um painel genérico.

- **O preenchimento diz a situação.** Um quadro de 12px acompanha a palavra: tracejado = previsto, contorno = sem registro, hachura = em andamento, cheio = provado, hachura vermelha = reprovado. Lê-se em preto e branco e por quem não distingue cores.
- **Cada cor tem o trabalho que tem na estrada.** Fundo cinza de concreto, texto e menu cor de asfalto. Azul da placa de quilômetro no que se aciona. Amarelo da faixa no item ativo do menu e em mais nada. Laranja de obra no que está em andamento, vermelho no que não pode seguir, verde no que foi aprovado. São tons próximos dos da sinalização, ajustados para tela; não são os oficiais.
- **Letra de placa.** Overpass, desenhada para sinalização de estrada, em tudo.
- **Linha, não enfeite.** Uma linha fina separa as partes. Sem sombra, sem fundo pastel, sem cartão dentro de cartão, sem rótulo acima do título, sem maiúsculas em rótulo.
- **O dado é o protagonista.** Ferramenta para 8 h de uso: sóbria, técnica, legível.
- **O cliente se reconhece.** A logo branca dele abre a barra esquerda, direto sobre o fundo escuro (sem ela, a padrão em negativo: o que é escuro vira branco e a cor que contrasta fica), e a cor lida da logo padrão pinta o que se aciona. As cores de situação são iguais para todos. O produto assina discreto, no rodapé.

## Cores

Tokens em `app/app/globals.css` (canais RGB e bloco `@theme`). Os nomes dos tokens são os antigos, para não reescrever as telas; os valores são estes. Nenhuma cor fora desta lista.

| Token | HEX | Uso |
|---|---|---|
| `--parchment` | `#e9eceb` | Concreto: fundo de toda página |
| `--paper` | `#ffffff` | Cartão, tabela, grade |
| `--forest-ink` | `#262b2f` | Asfalto: texto e menu (12,0:1 sobre o concreto) |
| `--lichen` | `#535b61` | Texto secundário (5,8:1) |
| `--stone` | `#5b6369` | Texto silencioso (5,1:1) |
| `--mist` | `#5f686e` | Metadado, carimbo de tempo |
| `--linha` | `#c3c9cb` | Linha que separa. Borda de campo é mais escura: `#7f888d` (3,6:1) |
| `--cabecalho` | `#d8dddd` | Cabeçalho de tabela, texto em asfalto (10,4:1) |
| `--menu-apoio` | `#b9c0c4` | Texto secundário no menu escuro (7,8:1) |
| `--accent-500` / `--accent-700` | `#0b4f86` | Azul da placa de km: botão, link, foco, borda do escolhido (7,1:1) |
| `--accent-900` | `#083a63` | Botão sob o ponteiro |
| `--accent-50` | `#e0eaf3` | Fundo do que está escolhido ou sob o ponteiro |
| `--accent-300` | `#f2c230` | Amarelo da faixa: só o item ativo e o contador do menu, com texto `#16191b` (10,5:1) |
| `--saffron` | `#7d500c` | Valor técnico sobre concreto (5,8:1) |
| `--status-ok-*` | texto `#14502f` · sinal `#1c6b43` | Provado, conforme, liberado |
| `--status-warn-*` | texto `#8a3c06` · sinal `#a84a08` | Em andamento, pendente, atenção |
| `--status-block-*` | texto `#8e2a24` · sinal `#a32d26` | Reprovado, não conforme, bloqueado |
| `--status-draft-*` | texto `#4a5257` · sinal `#5f686e` | Rascunho, previsto |

**Cor do cliente.** Os cinco tons `--accent-*` acima são os do sistema e valem quando o cliente não escolhe cor. A cor vem da logo padrão no envio (`app/lib/theme/coresDaLogo.ts`: a mais usada, sem contar preto, branco e cinza) e pode ser trocada no cadastro. Com cor no cadastro (`tenant.cor_acento`), `app/lib/theme/acento.ts` calcula os cinco a partir dela, com pelo menos 4,5:1 de leitura, e `AcentoDoCliente` os escreve na raiz da página. Por isso nenhum componente usa hex de azul ou amarelo: usa o token. O cadastro avisa quando a cor lembra verde, laranja ou vermelho de situação.

Os fundos `--status-*-bg` são para aviso com frase (o que aconteceu e o que fazer), nunca para a etiqueta de situação.

Gráficos: Teal `#003d3d`, Olive `#515c0b`, Plum `#7a2251`, Âmbar `#a36a14`, Iris `#652ea3`, Forest `#2a4e1c`, Ciano `#22B8B5`. Para SVG e PDF use `app/lib/theme/chart-colors.ts`. Limite aceito é faixa preenchida a 16%; ponto fora é quadrado hachurado vermelho, com o valor e o limite escritos (modelo: `GradeGraficoGranulometria`).

## Marca

- **Logomarca:** o nome `PaviTrack.Studio` em letras próprias, com P, T e S maiúsculos e sempre inteiro, com o símbolo à esquerda. O símbolo é o P feito de duas faixas de pista; a faixa de dentro e o ponto levam o destaque. São dois desenhos da mesma letra: com 200 px de largura ou mais, o que tem os cortes de acesso e o zebrado no T; abaixo disso, o sem cortes. `BrandWordmark` escolhe pela largura. As letras próprias existem só na logomarca e no material de divulgação: tela, laudo e etiqueta seguem em Overpass. Endosso `by vdc.studio` embaixo.
- **Fonte do desenho:** `app/lib/marca_desenho.ts` (contornos); nome em `app/lib/brand.ts`; componentes em `app/components/brand/`.
- **Destaque por fundo:** claro, azul da placa `#0b4f86`; escuro (barra esquerda), `#5aa9e0`; uma cor só (`mono`) para impressão. As letras seguem a cor do texto em volta. O azul da marca não muda com a cor do cliente.
- **Símbolo:** o P sozinho no quadrado azul, branco, com a faixa de dentro em `#5aa9e0`. Só em ícone do aplicativo e página de aviso; na etiqueta, sozinho, em uma cor e sem o quadrado. Nunca ao lado da logomarca, que já começa com ele.
- **Fundo transparente, sempre.** Toda aplicação da marca em imagem, a do sistema e a do cliente, é PNG de fundo transparente (ou SVG sem fundo), direto sobre a superfície. Nunca com caixa de cor atrás. Exceção técnica: `apple-touch-icon` e o ícone `maskable`, em que o quadrado azul é o próprio desenho e o celular pinta de preto o que for transparente. Um teste confere os arquivos.
- **Grafismos:** desenhos da marca em tom sobre tom, neutros, em dois lugares do sistema: testemunhos no pé da barra lateral (branco a 4%) e trechos no pé do e-mail (asfalto a 9%, PNG transparente). Um por peça, sempre atrás do texto, com o texto acima de 4,5:1 no pior encontro. Nunca em laudo, etiqueta, tabela ou atrás de dado. Contornos em `marca_desenho.ts`.
- **Movimento da marca:** só na entrada e em espera. Na entrada, a logomarca é pintada em 0,6 s (`LogomarcaAnimada`); a partir de 1024 px, a cena do testemunho passa uma vez por visita, com botão de pausa, e para quando a pessoa digita (`CenaDoTestemunho`). Com menos movimento no aparelho, tudo aparece pronto.
- **Carregamento:** nada aparece antes de 0,4 s. Abertura do sistema, troca de cliente e de obra: as faixas do símbolo correm (`EsperaMarca`). Troca de tela: zebrado de 6 px no alto e os blocos cinza da página; o destaque da logomarca pulsa no pé da barra. Andamento conhecido: azul cheio e zebrado de 64 px na frente. Com menos movimento, clareia e escurece.
- **Zebrado:** o risco do T repetido, em máscara (`.zebrado`, a cor vem de fora). Nas telas, só em espera. Em documento: manual, apresentação, proposta e divisão de seção de relatório gerencial. Nunca em laudo, ficha de ensaio, etiqueta, tabela ou formulário.
- Ícones PNG (favicon, apple-touch, 192, 512, maskable 512), a logomarca, o grafismo e as amostras de situação do e-mail saem de `app/scripts/gen-brand-icons.mjs`. O arquivo do e-mail mantém o nome antigo (`pavicycle-studio-lockup.png`), que e-mails já enviados referenciam.

## Letra

- **Overpass** (variável, um arquivo em `app/public/fonts`): `font-display`, `font-sans` e `font-mono` apontam para ela. `font-mono` só liga os algarismos de largura fixa.
- Pesos: 400 texto, 600 rótulo e situação, 700 título, botão e cabeçalho de tabela.
- Escala das telas: `app-h1` 28px · `app-h2` 20px · `app-card` 16px · `app-body` 14px · `app-label` 13px · `app-cell` 13px. Nada abaixo de 12px.
- Telas públicas de acesso (`AuthCardShell`: entrada, convite, senhas, restaurar conta, aceite): formulário à esquerda sobre branco e, a partir de 1024 px, o bloco do pavimento em isometria à direita (`CorteDoPavimento`, sem escala, fora da leitura de tela). Abaixo disso, só o formulário. Título em `h1` com `text-app-h1`.
- Escala maior (login, página pública, vazio grande): `mkt-display`, `mkt-heading`, `mkt-sub`, `mkt-body`.
- Sem maiúsculas em rótulo e sem espaço extra entre letras. Maiúscula fica só em campo de código e UF.
- Algarismos de largura fixa (`tnum`) em tabela, indicador e grade.

## Forma

- Cantos de 4px em tudo, menos no quadro de não conformidades (ver Cartão flutuante). Redondo inteiro só em foto de pessoa, contador e controle deslizante.
- Cartão (`elev-lattice`) = fundo branco e linha de 1px. Sombra só no que flutua (`shadow-modal`).
- **Cartão flutuante:** exceção só do quadro de não conformidades. O cartão (`nc-cartao`, canto de 10px) flutua com sombra suave sobre um balde de concreto (`nc-balde`, canto de 16px). Sobe 2px sob o cursor; na mão, inclina 1,5 grau e a sombra cresce. O balde que recebe ganha contorno na cor de ação. Não use essa sombra em outra tela sem decisão do dono.
- Foco: contorno de 3px na cor de ação, visível sobre concreto, branco e asfalto.
- Espaço entre blocos: 20 a 36px.

## Componentes

Reusar antes de criar (`app/components/ui/`):

| Componente | Quando usar |
|---|---|
| `StatusBadge` | Toda situação: amostra + palavra, sem fundo. Não recrie etiqueta colorida |
| `DataTable` + `Pagination` | Listagens: cabeçalho cinza, linha de 46px, sem listras. No celular a tabela rola de lado: a área é uma região com foco e nome (`ariaLabel`) e mostra uma sombra na borda enquanto há mais colunas, sem animação. Não refaça esse sinal em cada tela |
| `FormPanel` / `CadastroFlutuante` | Cadastro flutuante sobre a listagem (nunca accordion inline) |
| `Modal` / `Dialog` | Confirmação e diálogo |
| `KpiCard` | Indicadores do painel; `icone` recebe o ícone do assunto (18px) ou a amostra da situação |
| `EmptyState` / `ErrorState` / `PageLoading` / `Skeleton` | Estados vazio, erro e carregando |
| `CalcPopover` / `InfoPopover` / `TipBasic` | Fórmula e ajuda contextual |
| `Tabs` / `SegmentedControl` | Abas (traço de 3px em asfalto) e alternância |
| `Dropzone` | Upload de arquivo |
| `QrCode` / `QrScanner` | Ticket e leitura de QR em campo |
| `CommandPalette` | Busca global (Ctrl+K) |
| `BalaoFixo` (`app/components/ui/BalaoFixo.tsx`) | Cartão fixo no canto do mapa (base e largura toda no celular) para obra ou ponto apontado ou tocado; sem regra de negócio |
| `useMenuTeclado` (`app/lib/hooks/useMenuTeclado.ts`) | Teclado dos menus abertos por botão (seletor da obra e do cliente): foco no primeiro item ao abrir, Esc fecha e devolve o foco ao botão, setas, Home e End percorrem os `role="menuitem"` habilitados |
| `inputCls` | Classe padrão de campo |

Botões: `btn btn-fill` (cor de ação, texto branco) para a ação principal e `btn btn-outline` (contorno na cor de ação) para a outra; 42px de altura, `btn-sm` 36px. Nunca em forma de pílula.

Sinais pequenos (seta, conferido, alerta) vêm de `app/components/icons/sinais.tsx`, nunca de caractere solto (▲ ✓ ›).

## Padrões de tela

- Menu lateral em asfalto, com o grafismo dos testemunhos no pé; conteúdo sobre concreto.
- A tela começa pelo título (`app-h1`). Sem nome do grupo do menu acima dele.
- Toda tela que busca dado tem carregando (`loading.tsx` com `PageLoading`), vazio (`EmptyState`, dizendo por quê e o que fazer) e erro (`ErrorState`, com o que fazer).
- Cadastro abre flutuante por cima da listagem.
- Mapa de escolha de obra (`app/components/obras/mapa_camadas.ts`, `app/lib/domain/obra/hierarquia.ts`, `estilo_linha.ts`): nos níveis de zona e TH só linhas coloridas de 6px (`niveis-linha`), uma cor por grupo em `PALETA_GRUPOS`, na mesma ordem da lista; as outras zonas esmaecem a 30%. No nível de TH, a linha do TH vira base cinza de 10px a 25% e as obras ganham desenho por tipo. Alvo de toque da linha: 24px, e 44px em tela de toque.
- Desenho de obra por tipo (só no nível de obra; cor continua pela situação): duplicação = duas linhas de 3px deslocadas em pixels (`line-offset`), a da pista nova tracejada; marginal = 1 linha de 2,5px mais afastada do eixo (fator 1,8); faixa adicional = 1 linha de 4px junto ao eixo; demais = 1 linha de 5px no eixo. Lado não informado: linha no eixo, com a legenda "Lado não informado". A legenda "Traçado" lista só os estilos na tela.
- Cartão do furo de sondagem (`app/components/sondagem/CartaoFuro.tsx` sobre `BalaoFixo`): código e tipo, dados em lista de definição, perfil compacto de 240px com rolagem a 260px, e um botão "Abrir sondagem" de 44px; "Fechar" só quando fixado. Esqueleto de carregamento sem animação em movimento reduzido.
- Telas de campo (`/campo`, `/saidas`, `/caminhoes`) feitas para celular: alvo de toque ≥ 44px (campo ≥ 56px), câmera ao vivo.

## Camadas

Ordem de baixo para cima: cabeçalhos fixos (z 10–50), cadastro flutuante `FormPanel` (90–91), `Modal` e popover (95), barra de progresso (200), aviso de sessão expirada (`--z-aviso-sessao`, 300, em `globals.css`). Camada nova fica abaixo do aviso; um teste falha se algum `z-NN` o alcançar.

## Movimento

- Curva `ease-lattice` = `cubic-bezier(.2,.8,.2,1)` e as duas durações abaixo valem para tudo que não é gesto.
- `duration-state` 150ms (hover, estado de botão) · `duration-panel` 220ms (painel, drawer, modal).
- Mola só em superfície de gesto: no shell (gaveta no celular, barra inferior, indicador do item ativo), pela biblioteca Framer Motion, e no arraste do quadro de não conformidades (o cartão pousa em 300ms e os vizinhos deslizam). Criticamente amortecida por padrão (sem overshoot); um pouco de quique só quando o gesto trouxe velocidade.
- Navegação entre páginas não anima o conteúdo. O estado do próprio menu anima: indicador do item ativo e abrir/fechar grupo.
- Nunca animam: recálculo da grade de fichas, atalhos de teclado, hover de linha de lista.
- Respeita `prefers-reduced-motion`: deslizes e molas viram transição de opacidade de 150ms, e a carga em andamento pulsa em vez de girar.
- Todo botão responde no instante do toque: `.btn` afunda 2%, os outros esmaecem.
- Arrastar cartão no celular é toque longo (250ms); deslizar o dedo sempre rola a tela.

## Ícones

- Um por item do menu lateral e por destino da barra inferior; título de grupo é só texto.
- SVG plano. Grade 24×24, traço único de 1,75px em canto vivo (pontas quadradas, junções em quina), `currentColor`.
- Uma parte cheia por ícone, e só uma: o que o sistema registra ou mede (a camada, a amostra, a carga, o trecho). Vai na prop `cheio` de `NavIconBase`. Sinal simples (Novo, Fechar, Voltar, Menu, setas) fica só no traço.
- Todos são desenho próprio, inspirados na rodovia e no laboratório. Não copiar de biblioteca de terceiros.
- Um componente SVG por ícone, em três pastas de `app/components/icons/`: `nav/` (itens do menu, M01 a M45, e a base `NavIconBase`, que fixa o traço em 1,75), `acao/` (botões, A01 a A27) e `funcao/` (funções novas, F01 a F08). As pastas `acao/` e `funcao/` reusam a base de `nav/`; ícone que já existe no menu (F01 = Superfícies, F07 = Perfil da rodovia) é reexportado, não duplicado. Ícone novo não define cor nem traço próprios.
- Botão principal leva ícone e texto. Nenhum botão fica só com ícone, salvo fechar, voltar e a busca da barra do topo (`Topbar`, ícone Buscar, com `aria-label` "Buscar (⌘K)"). O botão de menu do celular leva o ícone e a palavra "Menu".
- Botões escritos direto em cada tela (Salvar, inclusive o enviar dos formulários, Editar, Excluir, Filtrar, Limpar filtros, Exportar, Baixar, Imprimir, Copiar, Reabrir, Tentar de novo) levam o ícone da ação antes do texto, com `inline-flex items-center gap-2 whitespace-nowrap`; 20 px no botão, 16 px em link ou botão pequeno. O "×" e o "✕" de remover item viram o ícone Excluir (lixeira): onde havia a palavra "Remover" ficam ícone e palavra; onde era só o símbolo fica só o ícone, com `aria-label` "Remover <o quê>" e o mesmo alvo de toque.
- `aria-hidden` quando o ícone está ao lado do texto.
- Nos componentes compartilhados o ícone entra uma vez e vale para todas as telas: `FormPanel` (pílula "+ ..." leva Novo, "Editar..." leva Editar, Fechar), `Modal`, `BackLink`, `VoltarComHistorico`, `ErrorState`, `CalcPopover`, `GradeActionBar`, `Topbar` e entrar no login. O "+" do rótulo vira o ícone; o nome acessível continua com o "+". Ícone de 20 px no botão e 16 px no link de voltar.
- O dono revisa o conjunto antes de entrar no código.

## Escopo e exceções

- Celular: sim nas telas de campo; telas de laboratório e admin são desktop-first (≥ 1280px) mas não podem quebrar no celular.
- Produto: app/painel (não site de marketing), exceto login e páginas públicas (`/c/<código>`).
- Tema: só claro. 
- Movimento: sóbrio.
- Conforme é verde, com a palavra junto. A cor de ação fica só para o que se aciona.
- Marca PaviTrack.Studio em toda tela, discreta: no computador, no pé da barra esquerda; no celular e nas telas sem barra, no fim da página (`RodapeEstrata`). Não sai na impressão.
- Laudo em PDF (`lib/export/pdf`): Overpass em dois arquivos estáticos (`fontes.ts`; o react-pdf não lê a fonte variável). Campos curtos vão dois por linha e texto longo ocupa a linha inteira; número alinha à direita; a unidade fica no rótulo; rótulo sem maiúsculas. Tabela de linhas sai em folha deitada, com o cabeçalho repetido; a estreita continua ao lado. Todo laudo, guia e ticket leva o nome da concessionária no alto, e laudo e guia também no pé de cada folha: sem o nome, o documento não sai.
- Laudo em PDF: a cor do cliente entra no nome dele, nos títulos, no código da ficha e nas réguas do cabeçalho e das seções, com o contraste ajustado por `paletaDoAcento`. Dado, linha de tabela, reprovado e a marca NÃO VALIDADO não mudam de cor.
- Etiqueta (60 × 40 mm, uma cor), cinco modelos no mesmo desenho: testemunho, concreto, amostra, equipamento e amostra de jazida. Tarja no alto com o código, sempre com 5 mm, o tipo e só o símbolo do sistema, com 5 mm e em uma cor; o nome do sistema não sai. O nome da concessionária sai em toda etiqueta e em todo ticket. Tarja cheia = peça tirada da pista; contornada = os outros quatro. O QR nunca encolhe e guarda 4 módulos de branco em volta.
- E-mail: a logo do cliente de quem recebe abre a mensagem, sobre branco, e a cor dele (ajustada por `paletaDoAcento`) pinta só o botão; sem cor no cadastro, o botão é azul da placa. Título antes da situação, situação com a amostra das telas (PNG em `public/brand/situacao/`), dados em duas colunas, citação em bloco de concreto, cantos de 4px. A logomarca do sistema leva um contorno branco fino, que some no branco e a mantém legível em tema escuro forçado. Cliente sem logo em PNG sai com o nome escrito; endereço sem cliente sai com a logomarca do sistema. O nome do sistema fica no rodapé.

## Não fazer

- Desligar o zoom do celular (`maximum-scale`, `user-scalable=no`).
- Remover o contorno de foco sem um substituto visível.
- `div` clicável no lugar de `button` ou `a`.
- `transition-all`.
- Bloquear colar em campo.
- Branco puro como fundo de página; preto puro como texto.
- Cor do cliente em situação, gráfico ou etiqueta.
- Situação só por cor, sem amostra e palavra.
- Etiqueta com fundo colorido, cartão dentro de cartão, listras em tabela.
- Rótulo acima do título, maiúsculas em rótulo, texto abaixo de 12px.
- Faixa colorida na lateral de cartão ou aviso.
- Cor hex escrita no componente fora dos tokens.
- Campo com fonte < 16px nas telas de celular (o iPhone dá zoom).
