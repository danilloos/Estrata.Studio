# DESIGN.md — Guia visual do Estrata.Studio

> Fonte dos valores: `app/app/globals.css` (variáveis e bloco `@theme`). Escopo: só tema claro, celular nas telas de campo, movimento sóbrio. Este arquivo é o resumo operacional para conferência de telas.

## Princípios

- Ferramenta de engenharia para 8 h de uso: sóbria, técnica, legível; o dado é o protagonista, não a decoração.
- Marca VDC (Forest Ink + parchment + ciano técnico) com forma Lattice: cantos arredondados, sombra leve, botão pílula.
- O cliente (tenant) aparece só no acento: navegação ativa, foco, links, seleção. Nunca em dado, status ou CTA.
- Conformidade é lida de relance: status com cor **e** ícone, valores técnicos em fonte mono com numerais tabulares.
- Sem ruído: sem gradiente fora do login, sem padrão de fundo, sem ilustração genérica.

## Cores

Tokens em `app/app/globals.css` (canais RGB e bloco `@theme`). Nenhuma cor fora desta lista.

| Token | HEX | Uso |
|---|---|---|
| `--parchment` | `#f7f6f2` | Canvas de toda página. Nunca branco puro no corpo |
| `--paper` | `#ffffff` | Card, tabela, grade, superfície elevada |
| `--forest-ink` | `#001f1f` | Texto primário, drawer, CTA preenchido, borda estrutural, cabeçalho de tabela |
| `--lichen` | `#5c7070` | Texto secundário |
| `--stone` | `#667474` | Texto silencioso (AA 4,50:1 sobre parchment) |
| `--mist` | `#889494` | Metadado, carimbo de tempo |
| `--slate` | `#455252` | Borda escura |
| `--meadow` | `#cdface` | Exclusivo do Category Pill Badge |
| `--amber` | `#D7A84A` | Valor técnico sobre Forest Ink; dot/borda. Nunca texto sobre parchment |
| `--saffron` | `#8d5c11` | Valor técnico sobre parchment (5,29:1) |
| `--accent-300` / `--accent-500` | `#22B8B5` | Acento do tenant (padrão VDC): nav ativa, anel de foco |
| `--accent-700` | `#0b6f6c` | Links e ação sobre parchment |
| `--accent-50` / `--accent-900` | `#e6f7f7` / `#083f3d` | Fundo e texto do acento |
| `--status-ok-*` | texto `#003d3d` · dot `#19B9B4` | Conforme / válido / liberado (ícone check) |
| `--status-warn-*` | texto `#8d5c11` · dot `#D7A84A` | Atenção / pendente (ícone triângulo) |
| `--status-block-*` | texto `#8E2A24` · dot `#B3352E` | Bloqueado / não conforme (ícone octógono) |
| `--status-draft-*` | texto `#455252` · dot `#889494` · bg `#eceae4` | Rascunho / neutro (ícone círculo) |
| `--section-overview` | `#e4f7f9` | Pastel Visão geral (só em card contido) |
| `--section-chain` | `#f8fbe7` | Pastel Cadeia produtiva |
| `--section-lab` | `#e1e1fa` | Pastel Controle tecnológico |
| `--section-registry` | `#fcf2fe` | Pastel Cadastros |
| `--support-buttercream` | `#fff3c2` | Faixa de contexto do admin |

Gráficos: Deep Teal `#003d3d`, Olive `#515c0b`, Plum `#7a2251`, Saffron `#a36a14`, Iris `#652ea3`, Deep Forest `#2a4e1c`, Ciano `#22B8B5`, Lichen `#5c7070`. Acento do tenant nunca é cor de dado. Status é fixo, nunca sobrescrito pelo tenant.

## Marca

- Ícone "Strata Section": 4 barras horizontais empilhadas e alinhadas à esquerda, cada uma mais curta e mais fina que a de cima (80 / 61,5 / 44,3 / 29,5 de largura; 22 / 15,7 / 12,6 / 9,4 de altura; vão 6,2; ponta direita redonda; quadro 100 × 100). Marca desenhada pelo titular. Wordmark: `Estrata` + ponto ciano + `Studio` em Space Grotesk 500; endosso `by vdc.studio` ao lado. Fonte do desenho: `app/components/brand/BrandMark.tsx`; nome em `app/lib/brand.ts`.
- Variante por fundo (contraste não textual ≥ 3:1): sobre parchment/branco, barra de cima em açafrão `#8d5c11` (5,3:1) e as outras em Forest Ink (16:1); sobre Forest Ink (menu lateral, ícones do app), barra de cima no ouro da marca `#C5973A` (6,5:1) e as outras em parchment (16:1); uma cor só (`currentColor`) para impressão em P&B.
- Ouro da marca `#C5973A`: exceção única à paleta, só no ícone e só sobre fundo escuro (constante `BRAND_GOLD`). Sobre parchment ele mede 2,5:1 e não pode ser usado; texto nunca usa ouro.
- Forma curta em espaço apertado: o ícone sozinho (`BrandIcon`). O texto `E.S` (`BrandWordmark short`) só existe na vitrine `/dev/swatch`.
- Loader de marca: as 4 barras pulsam de cima para baixo (opacidade); `prefers-reduced-motion` desliga.
- Ícones PNG (favicon, apple-touch, 192, 512, maskable 512) e o lockup do e-mail saem de `app/scripts/gen-brand-icons.mjs`, mesma geometria. O maskable usa a marca em 56% da largura (zona segura). E-mail usa o PNG `public/brand/pavicycle-studio-lockup.png` (cliente de e-mail não renderiza SVG; o nome do arquivo antigo fica porque o código do e-mail o referencia).

## Tipografia

- **Space Grotesk 500** (`font-display`): marca, H1–H2, número de KPI.
- **Inter 400/500/600** (`font-sans`): UI, corpo, rótulos, botões, tabela.
- **IBM Plex Mono 400/500** (`font-mono`): todo dado técnico — teor, massa, km, IDs, códigos de norma, fórmulas, eyebrows.
- Fontes self-hosted em `/public/fonts`, `font-display: swap`.

Escala de aplicação (telas operacionais): `app-h1` 26px · `app-h2` 20px · `app-card` 16px · `app-body` 14px · `app-label` 12px · `app-eyebrow` 11px mono uppercase +0.88px · `app-cell` 13px mono.
Escala de marketing (login, público, vazio grande): `mkt-display` 72px · `mkt-heading` 47px · `mkt-sub` 19px · `mkt-body` 16px · `mkt-caption` 11px.
Numerais tabulares (`tnum`) obrigatórios em tabela, KPI e grade.

## Espaçamento e forma

- Raios: `sm` 7px · `input` 12px · `card` 14px · `badge` 22px · `pill` 29px (botão). Nenhum canto vivo em elemento interativo.
- Elevação: `shadow-lattice` em card, painel, popover e menu (o anel de 1px substitui a borda). `shadow-modal` em overlay.
- Exceção: tabela, grade e carta de controle usam borda real de 1px (`border-data`), porque ali a linha é informação.
- Foco: anel do acento, 2px, offset 2px, visível sobre parchment, pastel e Forest Ink.
- State layers: hover 4%, press 8%.
- Ritmo de tela: gaps de 20–36px nas telas operacionais.

## Componentes

Reusar antes de criar (`app/components/ui/`):

| Componente | Quando usar |
|---|---|
| `StatusBadge` | Todo status (conforme/atenção/bloqueado/rascunho), sempre com ícone |
| `DataTable` + `Pagination` | Listagens. No celular a tabela rola de lado: a área é uma região com foco e nome (`ariaLabel`) e mostra uma sombra na borda enquanto há mais colunas, sem animação. Não refaça esse sinal em cada tela |
| `FormPanel` / `CadastroFlutuante` | Cadastro flutuante sobre a listagem (nunca accordion inline) |
| `Modal` / `Dialog` | Confirmação e diálogo |
| `KpiCard` | Indicadores do painel |
| `EmptyState` / `ErrorState` / `PageLoading` / `Skeleton` | Estados vazio, erro e carregando |
| `CalcPopover` / `InfoPopover` / `TipBasic` | Fórmula e ajuda contextual |
| `Tabs` / `SegmentedControl` | Abas e alternância |
| `Dropzone` | Upload de arquivo |
| `QrCode` / `QrScanner` | Ticket e leitura de QR em campo |
| `CommandPalette` | Busca global (Ctrl+K) |
| `BalaoFixo` (`app/components/ui/BalaoFixo.tsx`) | Cartão fixo no canto do mapa (base e largura toda no celular) para obra ou ponto apontado ou tocado; sem regra de negócio |
| `useMenuTeclado` (`app/lib/hooks/useMenuTeclado.ts`) | Teclado dos menus abertos por botão (seletor da obra e do cliente): foco no primeiro item ao abrir, Esc fecha e devolve o foco ao botão, setas, Home e End percorrem os `role="menuitem"` habilitados |
| `inputCls` | Classe padrão de campo |

Botões: par preenchido (Forest Ink, texto parchment) + contornado (borda 1.5px Forest Ink), raio pílula. CTA primário é sempre Forest Ink, nunca o acento do tenant.

## Padrões de tela

- Shell: drawer Forest Ink 260px ↔ rail 60px, 4 seções (Visão geral, Cadeia produtiva, Controle tecnológico, Cadastros), conteúdo em parchment.
- Card de cabeçalho da tela no pastel da seção; título `app-h1` + eyebrow mono.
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
- Mola só em superfície de gesto do shell (gaveta no celular, barra inferior, indicador do item ativo), pela biblioteca Framer Motion. Criticamente amortecida por padrão (sem overshoot); um pouco de quique só quando o gesto trouxe velocidade.
- Navegação entre páginas não anima o conteúdo. O estado do próprio menu anima: indicador do item ativo e abrir/fechar grupo.
- Nunca animam: recálculo da grade de fichas, atalhos de teclado, hover de linha de lista.
- Respeita `prefers-reduced-motion`: deslizes e molas viram transição de opacidade de 150ms.

## Ícones

- Um por item do menu lateral e por destino da barra inferior; título de grupo é só texto.
- SVG plano. Grade 24×24, traço único de 1,75px, pontas e junções redondas, `currentColor`, sem preenchimento.
- Genérico vem da biblioteca Lucide (ISC), copiado como SVG, sem dependência; de engenharia é desenho próprio.
- Um componente SVG por ícone, em três pastas de `app/components/icons/`: `nav/` (itens do menu, M01 a M45, e a base `NavIconBase`, que fixa o traço em 1,75), `acao/` (botões, A01 a A27) e `funcao/` (funções novas, F01 a F08). As pastas `acao/` e `funcao/` reusam a base de `nav/`; ícone que já existe no menu (F01 = Superfícies, F07 = Perfil da rodovia) é reexportado, não duplicado. Ícone novo não define cor nem traço próprios.
- Botão principal leva ícone e texto. Nenhum botão fica só com ícone, salvo fechar, voltar e a busca da barra do topo (`Topbar`, ícone Buscar, com `aria-label` "Buscar (⌘K)"). O botão de menu do celular leva o ícone e a palavra "Menu".
- Botões escritos direto em cada tela (Salvar, inclusive o enviar dos formulários, Editar, Excluir, Filtrar, Limpar filtros, Exportar, Baixar, Imprimir, Copiar, Reabrir, Tentar de novo) levam o ícone da ação antes do texto, com `inline-flex items-center gap-2 whitespace-nowrap`; 20 px no botão, 16 px em link ou botão pequeno. O "×" e o "✕" de remover item viram o ícone Excluir (lixeira): onde havia a palavra "Remover" ficam ícone e palavra; onde era só o símbolo fica só o ícone, com `aria-label` "Remover <o quê>" e o mesmo alvo de toque.
- `aria-hidden` quando o ícone está ao lado do texto.
- Nos componentes compartilhados o ícone entra uma vez e vale para todas as telas: `FormPanel` (pílula "+ ..." leva Novo, "Editar..." leva Editar, Fechar), `Modal`, `BackLink`, `VoltarComHistorico`, `ErrorState`, `CalcPopover`, `GradeActionBar`, `Topbar` e entrar no login. O "+" do rótulo vira o ícone; o nome acessível continua com o "+". Ícone de 20 px no botão e 16 px no link de voltar.
- O dono revisa o conjunto antes de entrar no código.

## Escopo e exceções

- Celular: sim nas telas de campo; telas de laboratório e admin são desktop-first (≥ 1280px) mas não podem quebrar no celular.
- Produto: app/painel (não site de marketing), exceto login e páginas públicas (`/c/<código>`).
- Tema: só claro. Tokens `data-theme="dark"` existem em `globals.css`, mas o escuro não é desenhado nem validado.
- Movimento: sóbrio.
- Eyebrow/tag em IBM Plex Mono 11px uppercase (`app-eyebrow`, `mkt-caption`): exceção à regra de texto ≥ 12px, confirmada pelo dono. Texto de 9–10,5px e corpo de 11–11,5px continuam como problema.
- Gradiente halo — só atrás do card de login e no loader de marca.
- Meadow `#cdface` — só no Category Pill Badge.
- Verde fica livre para o acento do tenant; conforme é ciano-petróleo, nunca verde.

## Não fazer

- Desligar o zoom do celular (`maximum-scale`, `user-scalable=no`).
- Remover o contorno de foco sem um substituto visível.
- `div` clicável no lugar de `button` ou `a`.
- `transition-all`.
- Bloquear colar em campo.
- Branco puro (`#ffffff`) como fundo de página.
- Preto puro como texto; o texto é Forest Ink.
- Âmbar `#D7A84A` como texto sobre parchment (2,3:1).
- Acento do tenant em dado, status ou botão primário.
- Status só por cor, sem ícone ou texto.
- Pastel em seção de largura total, linha de tabela, célula de grade ou botão.
- Cor hex escrita no componente fora dos tokens.
- Campo com fonte < 16px nas telas de celular (o iPhone dá zoom).
