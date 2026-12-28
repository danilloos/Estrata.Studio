/**
 * Cores de gráfico (T-89) — fonte única para SVG/canvas.
 *
 * Recharts (e libs de charting em geral) recebem `stroke`/`fill` como string
 * literal em atributo SVG — `var(--x)` não é portável ali (suporte
 * inconsistente entre navegadores em atributo de apresentação, ao contrário
 * de propriedade CSS). Por isso este módulo existe: espelha os HEX exatos
 * dos tokens de `globals.css` num único lugar TS, em vez de cada componente
 * de gráfico reinventar o próprio hex do tema antigo como o `CepChart` fazia antes
 * do rebranding.
 *
 * Ao mudar um valor aqui, mudar o par em `globals.css` também — são o
 * mesmo token, só que hex (SVG) em vez de canais (CSS var).
 */
export const CHART_COLORS = {
  saffron: "#7d500c", // valor/linha de média — DS §CEP "linha de média Saffron"
  okDot: "#1c6b43", // ponto/status conforme
  okText: "#14502f", // texto de status conforme
  warnDot: "#a84a08", // ponto/status de atenção
  warnText: "#8a3c06", // texto de status de atenção
  blockDot: "#a32d26", // ponto/linha fora de controle
  blockDark: "#8e2a24", // contorno de ponto não conforme
  mist: "#5f686e", // rótulo/eixo, texto mínimo
  dataBorder: "#c3c9cb", // grid/eixo — a mesma linha das telas
  sectionChain: "#e8ecec", // zona de especificação
  chartForest: "#2a4e1c", // camada de dado — matiz "revestimento" (mapa de calor)
  chartTeal: "#003d3d", // camada de dado — Mapas F6, estoque de ligante
  chartOlive: "#515c0b", // camada de dado — Mapas F6, fresagem
  chartPlum: "#7a2251", // camada de dado — categórico D26 (sondagens por tipo)
  chartIris: "#652ea3", // camada de dado — categórico D26 (sondagens por tipo)
  // ---- Camadas de entidade /mapas (T-154) — distintas das 4 analíticas acima ----
  mapObra: "#1d5bbf", // camada de entidade — obras
  mapTrechoAtivo: "#2e9e44", // camada de entidade — trechos em obra ativa
  mapUsina: "#c026d3", // camada de entidade — usinas asfálticas
  mapPilhaRap: "#7c3aed", // camada de entidade — pilhas de RAP
  mapLaboratorio: "#0891b2", // camada de entidade — laboratórios
  mapSondagem: "#92400e", // camada de entidade — sondagens (T-193)
  mapProducaoBolha: "#ea580c", // camada analítica (T-155/156) — bolha de produção por usina
  mapNcBolha: "#dc2626", // camada analítica (T-156) — bolha de NCs em tratamento, por obra
  mapNcEncerradaBolha: "#65a30d", // camada analítica — bolha de NCs encerradas, por obra
  mapNcCanceladaBolha: "#111827", // camada analítica — bolha de NCs canceladas, por obra
  mapRapBolha: "#9333ea", // camada analítica (T-156) — bolha de volumes de RAP por pátio
  mapNfeBolha: "#2563eb", // camada analítica (T-156) — bolha de recebimento de insumos (NF-e)
  mapEnsaioBolha: "#0d9488", // camada analítica (T-157) — bolha de ensaios por laboratório
  // ---- Escolha de obra /obras (T-207) — situação da obra ----
  obraAtiva: "#1c6b43", // = okDot
  obraPausada: "#a84a08", // = warnDot
  obraEncerrada: "#5f686e", // = mist
  mapFundoFallback: "#EEF1F0", // fundo do mapa sem chave MapTiler (T-207)
  mapContornoPonto: "#FFFFFF", // contorno do ponto/ícone de obra (T-207/T-212)
  // ---- Camadas de material da home /obras (T-212) — ícone branco sobre o disco (contraste ≥ 3:1) ----
  mapJazida: "#8a6d1f", // jazidas/empréstimos — ocre escuro, distinto de obraPausada
  mapPedreira: "#5b6475", // pedreiras — cinza-azulado, distinto de obraEncerrada
  // ---- Estrutura Lattice (também usado por lib/export/pdf — mesma
  // restrição do Recharts: react-pdf não lê CSS var, só string literal) ----
  forestInk: "#262b2f", // tinta (asfalto)
  lichen: "#535b61", // texto secundário
  stone: "#5b6369", // texto silencioso
  parchment: "#e9eceb", // fundo (concreto)
  azulClaro: "#e0eaf3", // fundo do código da ficha no PDF (= accent-50)
} as const;

/**
 * `itemSorter` do Tooltip do recharts 3: mantém as séries na ordem em que o gráfico as declara
 * (o padrão novo ordena por nome). Na Legend basta `itemSorter={null}`; o tipo do Tooltip não aceita `null`.
 */
export const ordemDeclarada = () => 0;
