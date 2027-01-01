import type { StatusBadgeStatus } from "@/lib/domain/types";
import type { MapaObraNc } from "@/lib/mapas/schema";
import type { KpiCardProps, KpiTendencia } from "@/components/ui/KpiCard";
import type { PendenciaOrigemTipo } from "@/lib/pendencia/schema";
import type { SegmentoTipoPista } from "@/lib/segmento/schema";
import type { TrechoTipo } from "@/lib/trecho/status";

/**
 * Schema da Home map-first (Fase 8, 2026-08-26).
 *
 * Substitui os mocks de `lib/home-data.ts` (T-09) por tipos alimentados por
 * dado real em `lib/home/queries.ts`. Fase 8.1 só entrega a camada de dados —
 * a integração no layout (mapa central + overlay de KPIs + sidebar de
 * alertas) é das fases seguintes (8.2-8.4).
 */

export interface HomeKpis {
  /** Soma de `lote_usinagem.quantidade_usinada_t` no mês corrente. */
  volumeCapMesT: number;
  /** Média de `lote_usinagem.teor_rap_aferido` (não-null) no mês corrente. */
  rapMedioPct: number | null;
  /** Contagem de `lote_usinagem` com `status = 'bloqueado'` (não filtrado por mês — são bloqueios ativos). */
  lotesBloqueados: number;
  /**
   * `vw_kpi_taxa_nc` filtrada pro mês corrente (T-101 — antes desta task
   * somava TODAS as linhas da view sem filtro de `mes`, um agregado
   * histórico acumulado disfarçado de "taxa do mês"). `getObraNc` (marker
   * do mapa) continua all-time de propósito — é posição geográfica
   * persistente da obra, não um KPI mensal.
   */
  taxaNcPct: number | null;
  /** T-101 — comparação com o mês anterior. `undefined` = sem base de comparação (mês anterior sem dado). */
  tendenciaVolumeCap?: KpiTendencia;
  tendenciaRap?: KpiTendencia;
  tendenciaNc?: KpiTendencia;
  /** Quem não vê relatórios (fiscal da usina, apontador): a taxa de NC nem é consultada e o cartão some. */
  semTaxaNc?: true;
}

/** Texto do balão do marcador da obra no mapa; null = sem linha de taxa (quem não vê relatórios). */
export function textoPopupNc(obraNc: MapaObraNc): string | null {
  if (obraNc.semTaxa) return null;
  return obraNc.taxaNcPct === null ? "Sem fichas avaliadas" : `${obraNc.taxaNcPct.toFixed(1)}% de não conformidade`;
}

export const HOME_KPIS_ZERO: HomeKpis = {
  volumeCapMesT: 0,
  rapMedioPct: null,
  lotesBloqueados: 0,
  taxaNcPct: null,
};

/**
 * Compara valor atual com o mês anterior (T-101) — pura, testável sem DB.
 *
 * Sem base de comparação (`anterior` null) ou sem valor atual (`atual`
 * null) → `undefined` (omite a tendência em vez de "+Infinity%"/quebrar).
 * `anterior === 0` com `atual === 0` → "flat" explícito (0/0 não é
 * "sem dado", é "não mudou nada"). `anterior === 0` com `atual !== 0` →
 * `undefined` (variação percentual de uma base zero não tem significado
 * numérico, mostrar "+∞%" seria enganoso).
 *
 * Limiar de 0.5 p.p. evita "up"/"down" por ruído de arredondamento quando
 * o valor é praticamente igual.
 */
export function calcularTendencia(
  atual: number | null,
  anterior: number | null
): KpiTendencia | undefined {
  if (atual === null || anterior === null) return undefined;
  if (anterior === 0) {
    return atual === 0 ? { direcao: "flat", delta: "0%" } : undefined;
  }
  const deltaPct = ((atual - anterior) / Math.abs(anterior)) * 100;
  const direcao: KpiTendencia["direcao"] =
    deltaPct > 0.5 ? "up" : deltaPct < -0.5 ? "down" : "flat";
  const sinal = deltaPct > 0 ? "+" : "";
  return { direcao, delta: `${sinal}${Math.round(deltaPct)}%` };
}

/**
 * Inverte a semântica positiva/negativa de uma tendência (T-101) — "taxa
 * de NC subiu" é RUIM mesmo com `direcao=up` (doc de `KpiTendencia`).
 */
function inverterSemantica(t: KpiTendencia | undefined): KpiTendencia | undefined {
  if (!t) return undefined;
  if (t.direcao === "flat") return t;
  return { ...t, positiva: t.direcao === "up" ? false : true };
}

/**
 * Formata `HomeKpis` pros 4 `<KpiCard>` do overlay (Fase 8.3). `tendencia`
 * chegou no T-101 pra volume/RAP/NC — `lotesBloqueados` fica sem
 * tendência de propósito: é contagem de bloqueios ATIVOS agora (não um
 * fluxo mensal), comparar com "mês anterior" não tem uma leitura única e
 * honesta sem um histórico de mudança de status que a tabela não guarda.
 */
/**
 * Indicadores extras da faixa da Home (T-153) — derivados de dados que a
 * página JÁ carrega para o mapa e a barra inferior. Ficam fora de `HomeKpis`
 * de propósito: `getHomeKpis` faz agregação no banco, estes são contagem do
 * que já veio, e criar query nova para recontar seria trabalho por nada.
 */
export interface HomeKpiExtras {
  trechosMonitorados: number;
  alertasAtivos: number;
  tarefasAtivas: number;
}

export function buildHomeKpiCards(
  kpis: HomeKpis,
  extras?: HomeKpiExtras
): KpiCardProps[] {
  const base: KpiCardProps[] = [
    {
      label: "Volume CAP no mês",
      value: kpis.volumeCapMesT.toLocaleString("pt-BR", { maximumFractionDigits: 1 }),
      unidade: "t",
      tendencia: kpis.tendenciaVolumeCap,
      valorAnimado: kpis.volumeCapMesT,
    },
    {
      label: "% RAP médio na massa",
      value: kpis.rapMedioPct === null ? "—" : kpis.rapMedioPct.toLocaleString("pt-BR", { maximumFractionDigits: 1 }),
      unidade: "%",
      tendencia: kpis.tendenciaRap,
      valorAnimado: kpis.rapMedioPct ?? undefined,
    },
    {
      label: "Lotes bloqueados",
      value: kpis.lotesBloqueados,
      unidade: "ativos",
      valorAnimado: kpis.lotesBloqueados,
    },
    ...(kpis.semTaxaNc
      ? []
      : [
          {
            label: "Taxa de não conformidade",
            value: kpis.taxaNcPct === null ? "—" : kpis.taxaNcPct.toLocaleString("pt-BR", { maximumFractionDigits: 1 }),
            unidade: "%",
            tendencia: inverterSemantica(kpis.tendenciaNc),
            valorAnimado: kpis.taxaNcPct ?? undefined,
          },
        ]),
  ];

  if (!extras) return base;

  return [
    ...base,
    {
      label: "Segmentos monitorados",
      value: extras.trechosMonitorados,
      unidade: "no mapa",
      valorAnimado: extras.trechosMonitorados,
    },
    {
      label: "Alertas ativos",
      value: extras.alertasAtivos,
      unidade: "abertos",
      valorAnimado: extras.alertasAtivos,
    },
    {
      label: "Minhas tarefas",
      value: extras.tarefasAtivas,
      unidade: "atribuídas",
      valorAnimado: extras.tarefasAtivas,
    },
  ];
}

export interface HomeCadeiaEtapa {
  /** Sigla 2 letras no badge. */
  icon: string;
  label: string;
  sub: string;
  /** CSS var do token `chart.*` — nunca hex direto (T-89). */
  bg: string;
  hasArrow: boolean;
}

export type AlertTone = "danger" | "warning";

/** Mapeia o tone de 4 categorias do StatusBadge pros 2 tons de alerta da Home. */
export function badgeStatusToAlertTone(status: StatusBadgeStatus): AlertTone {
  return status === "bloqueado" || status === "nao-conforme" || status === "reprovado"
    ? "danger"
    : "warning";
}

/**
 * Alerta real da Home (substitui `ALERTS_MOCK`) — projeção de `PendenciaRow`
 * (`lib/pendencia`) com georreferência quando a origem tiver coordenada.
 *
 * Fase 8.1 georreferencia só a origem `pilha` (única com `latitude`/
 * `longitude` própria hoje — `estoque_pilha`). `lote`/`nfe`/`ensaio` não têm
 * geo direta (lote não tem `trecho_id`; geo vive em `aplicacao_cbuq`, uma
 * camada acima) — ficam com `latitude`/`longitude` null e aparecem só na
 * sidebar, não como marker no mapa (decisão registrada no plano da Fase 8).
 */
export interface HomeAlerta {
  id: string;
  origem: PendenciaOrigemTipo;
  titulo: string;
  motivo: string;
  tone: AlertTone;
  href: string;
  latitude: number | null;
  longitude: number | null;
}

/**
 * Resumo de segmento pro popup do trecho no mapa (Fase 8.2) — projeção
 * enxuta de `SegmentoRow` (`lib/segmento/schema.ts`), sem os `km_num_*`
 * calculados (o popup mostra o texto livre `km_ref_*`, não o número).
 */
export interface HomeSegmentoResumo {
  id: string;
  ordem: number;
  kmRefInicial: string;
  kmRefFinal: string;
  tipoPista: SegmentoTipoPista;
  previsaoDuplicacao: boolean;
  marginalSulExiste: boolean;
  marginalNorteExiste: boolean;
  previsaoMarginalSul: boolean;
  previsaoMarginalNorte: boolean;
}

/**
 * Trecho pro mapa da Home (Fase 8.2) — `segmento` (Fase 7) não tem
 * geometria própria, então o marker no mapa é sempre do `trecho` pai;
 * os segmentos aparecem dentro do popup ao clicar.
 */
export interface HomeTrecho {
  id: string;
  rodovia: string;
  tipo: TrechoTipo;
  kmInicial: number;
  kmFinal: number | null;
  latitude: number;
  longitude: number;
  segmentos: HomeSegmentoResumo[];
}

// ----------------------------------------------------------------------------
// Atalhos — config estática (não é mock de dado, são rotas fixas do app).
// ----------------------------------------------------------------------------

export interface HomeShortcut {
  icon: string;
  label: string;
  desc: string;
  href: string;
}

/**
 * Atalhos estáticos do rodapé (Fase 8.4). Migrado de `lib/home-data.ts`
 * (T-09) sem mudança — são rotas canônicas do app, não dado de negócio.
 */
export const HOME_SHORTCUTS: HomeShortcut[] = [
  { icon: "NF", label: "Nova NF-e", desc: "Cadastrar entrada de ligante", href: "/nfe" },
  { icon: "US", label: "Novo lote", desc: "Registrar lote de usinagem", href: "/lotes" },
  { icon: "RA", label: "Nova pilha RAP", desc: "Cadastrar pilha georreferenciada", href: "/rap" },
  { icon: "BI", label: "Ver indicadores", desc: "Abrir dashboard de BI", href: "/qualidade" },
];

/**
 * Quem não vê relatórios (fiscal da usina, apontador) só recebe o que o menu dele tem: saem indicadores, NF-e e RAP; quem a
 * guarda de `/lotes` barra (apontador) não recebe "Novo lote". Quem vê relatórios e não escreve na obra (visualizador) fica só
 * com os indicadores: os outros atalhos abrem cadastro.
 */
export function atalhosDaHome(verRelatorios: boolean, verLotes: boolean, escreve: boolean): HomeShortcut[] {
  return HOME_SHORTCUTS.filter((s) => {
    if (s.href === "/qualidade") return verRelatorios;
    if (s.href === "/lotes") return verLotes && (escreve || !verRelatorios);
    return verRelatorios && escreve;
  });
}

/** Q-04: `/home?aviso=…` depois que `exigirVerRelatorios` barra a rota; a tela inicial explica o porquê. */
export const AVISO_SEM_RELATORIOS = "sem-relatorios";
export const TEXTO_AVISO_SEM_RELATORIOS = "Seu perfil não tem acesso a fichas, indicadores e não conformidades.";

/** Aviso irmão: tela de campo que o perfil não abre (ex.: detalhe do lote para o apontador). */
export const AVISO_SEM_ACESSO_TELA = "sem-acesso-tela";
export const TEXTO_AVISO_SEM_ACESSO_TELA = "Seu perfil não tem acesso a esta tela.";
