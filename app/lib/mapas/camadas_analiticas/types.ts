/**
 * Tipos + metadados das camadas de ENTIDADE do /mapas (T-154).
 *
 * Motor WebGL (`MapaCamadas`) consome `CamadasEntidadeData` + `CAMADAS_ENTIDADE_META`.
 * As camadas ANALÍTICAS (bolha/heatmap, T-156/157) estendem este módulo no
 * mesmo mapa. Escopo: todos os projetos acessíveis ao usuário via
 * `listAccessibleObras` (spec item 50 — obra ativa vira só zoom inicial).
 */

import { CHART_COLORS } from "@/lib/theme/chart-colors";

export const CAMADA_ENTIDADE_IDS = [
  "obras",
  "trechos_ativos",
  "trechos_inativos",
  "jazidas",
  "usinas",
  "pilhas_rap",
  "laboratorios",
  "sondagens",
] as const;
export type CamadaEntidadeId = (typeof CAMADA_ENTIDADE_IDS)[number];

export interface PontoCamada {
  id: string;
  camada: CamadaEntidadeId;
  /** Rótulo principal (popup/título). */
  label: string;
  /** Linha secundária do popup. */
  detalhe: string | null;
  latitude: number;
  longitude: number;
  /** Rota de detalhe, se a entidade tiver página própria. */
  href: string | null;
}

export interface CamadaEntidadeMeta {
  id: CamadaEntidadeId;
  label: string;
  cor: string;
}

export const CAMADAS_ENTIDADE_META: readonly CamadaEntidadeMeta[] = Object.freeze([
  { id: "obras", label: "Obras", cor: CHART_COLORS.mapObra },
  { id: "trechos_ativos", label: "Segmentos ativos", cor: CHART_COLORS.mapTrechoAtivo },
  { id: "trechos_inativos", label: "Segmentos inativos", cor: CHART_COLORS.mist },
  { id: "jazidas", label: "Jazidas", cor: CHART_COLORS.warnDot },
  { id: "usinas", label: "Usinas", cor: CHART_COLORS.mapUsina },
  { id: "pilhas_rap", label: "Pilhas de RAP", cor: CHART_COLORS.mapPilhaRap },
  { id: "laboratorios", label: "Laboratórios", cor: CHART_COLORS.mapLaboratorio },
  { id: "sondagens", label: "Sondagens", cor: CHART_COLORS.mapSondagem },
]);

export interface CamadasEntidadeData {
  obras: readonly PontoCamada[];
  trechos_ativos: readonly PontoCamada[];
  trechos_inativos: readonly PontoCamada[];
  jazidas: readonly PontoCamada[];
  usinas: readonly PontoCamada[];
  pilhas_rap: readonly PontoCamada[];
  laboratorios: readonly PontoCamada[];
  sondagens: readonly PontoCamada[];
}

/**
 * Camadas ANALÍTICAS (T-155 filtro temporal + T-156/157 bolha/calor).
 *
 * Ao contrário das camadas de entidade (1 ponto = 1 registro), aqui o dado
 * bruto por evento (ex.: 1 lote usinado) é carregado sem agregação — a
 * agregação por bolha acontece client-side (`agregacao.ts`) toda vez que o
 * filtro temporal muda, sem novo round-trip ao servidor (escala esperada de
 * milhares de eventos, agregação em memória é trivial).
 */
export interface FiltroTemporal {
  /** ISO `yyyy-mm-dd`, inclusive. `null` = sem limite inferior. */
  inicio: string | null;
  /** ISO `yyyy-mm-dd`, inclusive. `null` = sem limite superior. */
  fim: string | null;
}

/** Evento bruto de produção (1 lote de usinagem) — campo canônico de data: `data_usinagem`. */
export interface PontoProducaoUsina {
  id: string;
  usinaId: string;
  usinaNome: string;
  latitude: number;
  longitude: number;
  quantidadeT: number;
  /** ISO `yyyy-mm-dd`. */
  dataUsinagem: string;
}

/** Ponto agregado de camada analítica (bolha proporcional ao `valor`). */
export interface PontoBolha {
  id: string;
  label: string;
  detalhe: string;
  latitude: number;
  longitude: number;
  valor: number;
  href: string | null;
}

/* ---------------------------------------------------------------------------
 * T-156 resto + T-157 — as 6 camadas analíticas restantes (NCs, RAP, calor de
 * aplicação, NF-e, calor por empreiteira, ensaios). Mesmo contrato da 1ª: o
 * evento bruto desce do servidor (queries.ts), a agregação por bolha/pt de
 * calor acontece client-side (agregacao.ts) sob o filtro temporal global.
 * ------------------------------------------------------------------------- */

/** Evento bruto de NC (1 tarefa de origem 'nc') — data canônica: `criado_em` (timestamptz). */
export interface PontoNc {
  id: string;
  obraId: string;
  obraNome: string;
  latitude: number;
  longitude: number;
  /** ISO timestamptz — `dentroDoFiltro` normaliza com slice(0,10) (UTC). */
  criadoEm: string;
}

/** Evento bruto de RAP fresado (1 registro de fresagem) — data canônica: `data` (date). */
export interface PontoRap {
  id: string;
  patioId: string;
  patioNome: string;
  latitude: number;
  longitude: number;
  volumeM3: number;
  /** ISO `yyyy-mm-dd`. */
  data: string;
}

/** Evento bruto de aplicação de massa — data canônica: `data_aplicacao` (date). */
export interface PontoAplicacao {
  id: string;
  latitude: number;
  longitude: number;
  quantidadeT: number;
  /** ISO `yyyy-mm-dd`. */
  dataAplicacao: string;
}

/** Evento bruto de NF-e recebida — data canônica: `data_nf` (date). */
export interface PontoNfe {
  id: string;
  usinaId: string;
  usinaNome: string;
  latitude: number;
  longitude: number;
  quantidadeT: number;
  /** ISO `yyyy-mm-dd`. */
  dataNf: string;
}

/**
 * Evento bruto de produção por empreiteira (1 etapa) — data canônica:
 * `periodo_medicao.mes_referencia` (date, 1º dia do mês; granularidade
 * mensal do período de medição, não data exata de execução).
 */
export interface PontoProducaoEtapa {
  id: string;
  latitude: number;
  longitude: number;
  /** Domínio producao_etapa.unidade: 'm3' | 'm2' | 't' | 'ml'. */
  unidade: string;
  quantidade: number;
  /** ISO `yyyy-mm-dd` (mês de referência). */
  mesReferencia: string;
}

/** Evento bruto de ensaio — data canônica: `data` (timestamptz). Ensaios sem
 * `laboratorio_id` (FK T-72, sem backfill) ficam fora da camada. */
export interface PontoEnsaio {
  id: string;
  laboratorioId: string;
  laboratorioNome: string;
  latitude: number;
  longitude: number;
  /** ISO timestamptz — normalizado com slice(0,10) no filtro. */
  data: string;
}

/** Ponto de camada de calor (heatmap) — `peso` pondera a densidade. */
export interface PontoCalor {
  id: string;
  latitude: number;
  longitude: number;
  peso: number;
}

export const CAMADA_ANALITICA_IDS = [
  "producao_usinas",
  "ncs_tratamento",
  "ncs_encerradas",
  "ncs_canceladas",
  "rap_patios",
  "aplicacao_massa",
  "nfe_usinas",
  "producao_empreiteira",
  "ensaios_laboratorio",
] as const;
export type CamadaAnaliticaId = (typeof CAMADA_ANALITICA_IDS)[number];
/** NC em três camadas, uma por situação, para ligar e desligar em separado. */
export type CamadaNcId = Extract<CamadaAnaliticaId, `ncs_${string}`>;

export type CamadaAnaliticaTipo = "bolha" | "calor";

export interface CamadaAnaliticaMeta {
  id: CamadaAnaliticaId;
  label: string;
  /** `bolha` = circle proporcional ao valor; `calor` = layer heatmap nativa. */
  tipo: CamadaAnaliticaTipo;
  /** Cor do chip/da bolha; camadas de calor usam a rampa forest (chip). */
  cor: string;
}

export const CAMADAS_ANALITICAS_META: readonly CamadaAnaliticaMeta[] = Object.freeze([
  { id: "producao_usinas", label: "Produção de usinas", tipo: "bolha", cor: CHART_COLORS.mapProducaoBolha },
  { id: "ncs_tratamento", label: "NCs em tratamento", tipo: "bolha", cor: CHART_COLORS.mapNcBolha },
  { id: "ncs_encerradas", label: "NCs encerradas", tipo: "bolha", cor: CHART_COLORS.mapNcEncerradaBolha },
  { id: "ncs_canceladas", label: "NCs canceladas", tipo: "bolha", cor: CHART_COLORS.mapNcCanceladaBolha },
  { id: "rap_patios", label: "Volumes de RAP", tipo: "bolha", cor: CHART_COLORS.mapRapBolha },
  { id: "aplicacao_massa", label: "Aplicação de massa", tipo: "calor", cor: CHART_COLORS.chartForest },
  { id: "nfe_usinas", label: "Recebimento de insumos", tipo: "bolha", cor: CHART_COLORS.mapNfeBolha },
  { id: "producao_empreiteira", label: "Produção por empreiteira", tipo: "calor", cor: CHART_COLORS.chartForest },
  { id: "ensaios_laboratorio", label: "Ensaios por laboratório", tipo: "bolha", cor: CHART_COLORS.mapEnsaioBolha },
]);

/** Dados brutos das 9 camadas analíticas — carregados de uma vez (`loadCamadasAnaliticas`). */
export interface CamadasAnaliticasData {
  producao_usinas: readonly PontoProducaoUsina[];
  ncs_tratamento: readonly PontoNc[];
  ncs_encerradas: readonly PontoNc[];
  ncs_canceladas: readonly PontoNc[];
  rap_patios: readonly PontoRap[];
  aplicacao_massa: readonly PontoAplicacao[];
  nfe_usinas: readonly PontoNfe[];
  producao_empreiteira: readonly PontoProducaoEtapa[];
  ensaios_laboratorio: readonly PontoEnsaio[];
}
