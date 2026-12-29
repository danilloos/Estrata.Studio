import "server-only";
import { logger } from "@/lib/logger";
import { createServerClient } from "@/lib/supabase-server";
import { listPendencias } from "@/lib/pendencia/queries";
import { listPilhas } from "@/lib/pilha/queries";
import { listSegmentosByObra } from "@/lib/segmento/queries";
import { isTrechoTipo } from "@/lib/trecho/status";
import {
  badgeStatusToAlertTone,
  calcularTendencia,
  HOME_KPIS_ZERO,
  type HomeAlerta,
  type HomeCadeiaEtapa,
  type HomeKpis,
  type HomeSegmentoResumo,
  type HomeTrecho,
} from "./schema";
import { inicioDoMesLocal } from "@/lib/domain/format";
import { faixaKmTexto } from "@/lib/domain/obra/rotulo";
import { rotuloPacote } from "@/lib/domain/obra/hierarquia";
import { filtroLotesDaObra, volumeNaObra } from "@/lib/lote/escopo";

/**
 * Queries server-only da Home map-first (Fase 8.1, 2026-08-26).
 *
 * Substitui `lib/home-data.ts` (mock desde T-09) — todas as fontes abaixo
 * já existem e são reais (T-24 pendências, Mapas F6 `vw_kpi_taxa_nc`,
 * `lote_usinagem`/`nota_fiscal`/`aplicacao_cbuq`). Padrão espelhado em
 * `lib/mapas/queries.ts`: nunca lança, retorna zero-safe em erro.
 */

/** ISO date (yyyy-mm-dd) do 1º dia do mês corrente — mesmo helper local de `lib/mapas/queries.ts`. */
function inicioDoMesCorrente(): string {
  return inicioDoMesLocal(0);
}

/** ISO date do 1º dia do mês anterior (T-101 — base de comparação da tendência). */
function inicioDoMesAnterior(): string {
  return inicioDoMesLocal(1);
}

/** Agrega rows de `lote_usinagem` (volume + % RAP médio) — mesma lógica pro mês atual e anterior. */
function agregarLotesUsinagem(
  rows: readonly { quantidade_usinada_t: number | string | null; teor_rap_aferido: number | string | null }[]
): { volumeT: number; rapMedioPct: number | null } {
  const volumeT = rows.reduce((acc, r) => acc + Number(r.quantidade_usinada_t ?? 0), 0);
  const comRap = rows.filter((r) => r.teor_rap_aferido !== null);
  const rapMedioPct =
    comRap.length > 0
      ? Math.round((comRap.reduce((acc, r) => acc + Number(r.teor_rap_aferido ?? 0), 0) / comRap.length) * 100) / 100
      : null;
  return { volumeT, rapMedioPct };
}

/** Agrega rows de `vw_kpi_taxa_nc` (já filtradas por `mes`) num único % — mesma lógica pro mês atual e anterior. */
function agregarTaxaNc(rows: readonly { nc_count: number | string | null; avaliados: number | string | null }[]): number | null {
  const totalAvaliados = rows.reduce((acc, r) => acc + Number(r.avaliados ?? 0), 0);
  const totalNc = rows.reduce((acc, r) => acc + Number(r.nc_count ?? 0), 0);
  return totalAvaliados > 0 ? Math.round((totalNc / totalAvaliados) * 10000) / 100 : null;
}

/** Resposta vazia no lugar da consulta da taxa de NC (quem não vê relatórios). */
const SEM_LINHAS = Promise.resolve({
  data: [] as { nc_count: number | string | null; avaliados: number | string | null }[],
  error: null,
});

/**
 * KPIs da Home (substitui `KPI_MOCK`).
 *
 * `volumeCapMesT`/`rapMedioPct` — mesma agregação client-side de
 * `listUsinasProducao` (mig 0016), sobre todos os lotes do mês (não só os
 * com `usina_id`). `taxaNcPct` usa a mesma view de `getObraNc`
 * (`vw_kpi_taxa_nc`), mas filtrada por `mes` (T-101) — `getObraNc` (marker
 * do mapa) soma all-time de propósito, a Home mostra o mês corrente.
 *
 * T-101: busca a mesma janela do mês ANTERIOR em paralelo pra calcular
 * `tendencia*` (`calcularTendencia`, puro, em schema.ts). `lotesBloqueados`
 * fica de fora — é contagem de bloqueios ativos AGORA, não um fluxo
 * mensal (ver doc de `HomeKpis`).
 */
export async function getHomeKpis(obraId: string, verRelatorios = true): Promise<HomeKpis> {
  const supabase = await createServerClient();
  const inicioAtual = inicioDoMesCorrente();
  const inicioAnterior = inicioDoMesAnterior();
  // T-250 fatia 4a: lote antigo da obra + lote novo das usinas que atendem a obra.
  const escopo = await filtroLotesDaObra(supabase, obraId);

  const [
    { data: lotesMes, error: lotesErr },
    { data: lotesMesAnterior, error: lotesAnteriorErr },
    { count: lotesBloqueados, error: bloqErr },
    { data: nc, error: ncErr },
    { data: ncAnterior, error: ncAnteriorErr },
  ] = await Promise.all([
    supabase
      .from("lote_usinagem")
      .select("id, obra_id, quantidade_usinada_t, teor_rap_aferido")
      .or(escopo)
      .gte("data_usinagem", inicioAtual),
    supabase
      .from("lote_usinagem")
      .select("id, obra_id, quantidade_usinada_t, teor_rap_aferido")
      .or(escopo)
      .gte("data_usinagem", inicioAnterior)
      .lt("data_usinagem", inicioAtual),
    supabase
      .from("lote_usinagem")
      .select("id", { count: "exact", head: true })
      .or(escopo)
      .eq("status", "bloqueado"),
    // Campo: sem acesso a relatórios (fiscal da usina, apontador) a taxa de NC nem é consultada.
    verRelatorios
      ? supabase.from("vw_kpi_taxa_nc").select("nc_count, avaliados").eq("obra_id", obraId).eq("mes", inicioAtual)
      : SEM_LINHAS,
    verRelatorios
      ? supabase.from("vw_kpi_taxa_nc").select("nc_count, avaliados").eq("obra_id", obraId).eq("mes", inicioAnterior)
      : SEM_LINHAS,
  ]);

  if (lotesErr) logger.warn({ err: lotesErr }, "[home.getHomeKpis.lotesMes]");
  if (lotesAnteriorErr) logger.warn({ err: lotesAnteriorErr }, "[home.getHomeKpis.lotesMesAnterior]");
  if (bloqErr) logger.warn({ err: bloqErr }, "[home.getHomeKpis.bloqueados]");
  if (ncErr) logger.warn({ err: ncErr }, "[home.getHomeKpis.nc]");
  if (ncAnteriorErr) logger.warn({ err: ncAnteriorErr }, "[home.getHomeKpis.ncAnterior]");

  // DECISÃO-80: o lote da usina conta, nesta obra, só as saídas com destino = a obra.
  type LinhaLote = { id: string; obra_id: string | null; quantidade_usinada_t: number | string | null; teor_rap_aferido: number | string | null };
  const [lotesMesObra, lotesAnteriorObra] = await Promise.all([
    volumeNaObra(supabase, obraId, (lotesMes ?? []) as LinhaLote[]),
    volumeNaObra(supabase, obraId, (lotesMesAnterior ?? []) as LinhaLote[]),
  ]);
  const atual = agregarLotesUsinagem(lotesMesObra);
  const anterior = agregarLotesUsinagem(lotesAnteriorObra);
  const taxaNcPct = agregarTaxaNc(nc ?? []);
  const taxaNcPctAnterior = agregarTaxaNc(ncAnterior ?? []);

  // Erro em qualquer um dos 2 meses → suprime a tendência em vez de
  // calcular sobre um fallback `[]`→0: `calcularTendencia(0, 0)` retornaria
  // "flat" com confiança, mas 0 aqui é "não sei" (erro), não "não mudou".
  const lotesOk = !lotesErr && !lotesAnteriorErr;
  const ncOk = !ncErr && !ncAnteriorErr;

  return {
    volumeCapMesT: atual.volumeT,
    rapMedioPct: atual.rapMedioPct,
    lotesBloqueados: bloqErr ? HOME_KPIS_ZERO.lotesBloqueados : (lotesBloqueados ?? 0),
    taxaNcPct,
    tendenciaVolumeCap: lotesOk ? calcularTendencia(atual.volumeT, anterior.volumeT) : undefined,
    tendenciaRap: lotesOk ? calcularTendencia(atual.rapMedioPct, anterior.rapMedioPct) : undefined,
    tendenciaNc: ncOk ? calcularTendencia(taxaNcPct, taxaNcPctAnterior) : undefined,
    ...(verRelatorios ? {} : { semTaxaNc: true as const }),
  };
}

/**
 * Cadeia de rastreabilidade (substitui `CHAIN_STEPS_MOCK`) — 5 contagens
 * simples, sem cálculo geo caro (ex.: "km executados" viraria soma de
 * extensão de trecho por aplicação — fora do escopo da Fase 8.1; a etapa
 * Aplicação mostra contagem de lançamentos no mês em vez de km).
 */
export async function getHomeCadeia(obraId: string, verRelatorios = true): Promise<HomeCadeiaEtapa[]> {
  const supabase = await createServerClient();
  const inicioMes = inicioDoMesCorrente();

  const [
    { count: nfesAtivas, error: nfeErr },
    { data: lotesMes, error: loteErr },
    { count: aplicacoesMes, error: aplicErr },
    { data: nc, error: ncErr },
  ] = await Promise.all([
    // 0248: sem acesso a relatórios o banco não entrega nota; a etapa sai da cadeia em vez de dizer "0 ativas".
    verRelatorios
      ? supabase.from("nota_fiscal").select("id", { count: "exact", head: true }).eq("obra_id", obraId).eq("status", "valido")
      : { count: 0, error: null },
    supabase
      .from("lote_usinagem")
      .select("id, dosagem_id")
      .or(await filtroLotesDaObra(supabase, obraId))
      .gte("data_usinagem", inicioMes),
    supabase
      .from("aplicacao_cbuq")
      .select("id", { count: "exact", head: true })
      .eq("obra_id", obraId)
      .is("excluido_em", null)
      .gte("data_aplicacao", inicioMes),
    // Campo: o cartão "Ensaios" é indicador de relatório; sem acesso a relatórios nem a consulta roda.
    verRelatorios ? supabase.from("vw_kpi_taxa_nc").select("nc_count, avaliados").eq("obra_id", obraId) : SEM_LINHAS,
  ]);

  if (nfeErr) logger.warn({ err: nfeErr }, "[home.getHomeCadeia.nfe]");
  if (loteErr) logger.warn({ err: loteErr }, "[home.getHomeCadeia.lotes]");
  if (aplicErr) logger.warn({ err: aplicErr }, "[home.getHomeCadeia.aplicacoes]");
  if (ncErr) logger.warn({ err: ncErr }, "[home.getHomeCadeia.nc]");

  const lotes = lotesMes ?? [];
  const dosagensDistintas = new Set(lotes.map((l) => l.dosagem_id).filter(Boolean)).size;

  const totalAvaliados = (nc ?? []).reduce((acc, r) => acc + Number(r.avaliados ?? 0), 0);
  const totalNc = (nc ?? []).reduce((acc, r) => acc + Number(r.nc_count ?? 0), 0);
  const pctConforme = totalAvaliados > 0 ? Math.round((1 - totalNc / totalAvaliados) * 1000) / 10 : null;

  return [
    ...(verRelatorios
      ? [{ icon: "NF", label: "NF-e Ligante", sub: `${nfesAtivas ?? 0} ativas`, bg: "var(--chart-forest)", hasArrow: true }]
      : []),
    { icon: "PD", label: "Dosagem", sub: `${dosagensDistintas} projeto(s)`, bg: "var(--chart-teal)", hasArrow: true },
    { icon: "US", label: "Usinagem", sub: `${lotes.length} lote(s)/mês`, bg: "var(--chart-olive)", hasArrow: true },
    // Sem a etapa Ensaios, a Aplicação é a última da cadeia: sem seta para uma etapa que não aparece.
    { icon: "AP", label: "Aplicação", sub: `${aplicacoesMes ?? 0} lançamento(s)/mês`, bg: "var(--chart-iris)", hasArrow: verRelatorios },
    ...(verRelatorios
      ? [
          {
            icon: "EN",
            label: "Ensaios",
            sub: pctConforme === null ? "sem fichas avaliadas" : `${pctConforme.toFixed(1)}% conforme`,
            bg: "var(--chart-cyan)",
            hasArrow: false,
          },
        ]
      : []),
  ];
}

/**
 * Alertas reais (substitui `ALERTS_MOCK`) — projeção de `listPendencias`
 * (T-24, composição real de NF-e/Lote/Pilha/Ensaio/Ensaio faltante/Amostragem)
 * com georreferência quando a origem for `pilha` (única com lat/lng própria
 * hoje — ver nota em `schema.ts::HomeAlerta`). Limitado a 8 (mais recentes
 * primeiro, `listPendencias` já ordena) — a Home mostra o essencial; a lista
 * completa continua em `/pendencias`.
 *
 * `{ page: 0 }` (T-112): evita full-table scan de NF-e/Lote/Ensaio — pega só
 * a 1ª página (`LISTAGEM_PAGE_SIZE=50`) por fonte antes de compor, suficiente
 * para os 8 mais recentes sem crescer com o histórico do tenant.
 */
export async function getHomeAlertas(obraId: string): Promise<HomeAlerta[]> {
  const [{ rows: pendencias }, pilhas] = await Promise.all([
    listPendencias(obraId, { page: 0 }),
    listPilhas(obraId),
  ]);

  const pilhaGeoPorId = new Map(
    pilhas.map((p) => [p.id, { latitude: p.latitude, longitude: p.longitude }])
  );

  return pendencias.slice(0, 8).map((p) => {
    const geo = p.origem_tipo === "pilha" ? pilhaGeoPorId.get(p.id) : undefined;
    return {
      id: p.id,
      origem: p.origem_tipo,
      titulo: p.titulo,
      motivo: p.motivo,
      tone: badgeStatusToAlertTone(p.badge_status),
      href: p.href,
      latitude: geo?.latitude ?? null,
      longitude: geo?.longitude ?? null,
    };
  });
}

/**
 * Trechos da obra com segmentos aninhados, pro mapa da Home (Fase 8.2).
 *
 * `trecho.latitude`/`longitude` são NOT NULL desde a mig 0016 (linear ou
 * pontual) — todo trecho sempre tem marker. Segmentos vêm de
 * `listSegmentosByObra` (Fase 7) e são agrupados client-side por
 * `trecho_id` (mesmo padrão 2-query de `lib/trecho/aplicacao/queries.ts`).
 */
export async function getHomeTrechos(obraId: string): Promise<HomeTrecho[]> {
  const supabase = await createServerClient();
  const [{ data: trechos, error }, segmentos] = await Promise.all([
    supabase
      .from("trecho")
      .select("id, rodovia, tipo, km_inicial, km_final, latitude, longitude")
      .eq("obra_id", obraId)
      .is("excluido_em", null),
    listSegmentosByObra(obraId),
  ]);

  if (error) {
    logger.warn({ err: error }, "[home.getHomeTrechos]");
    return [];
  }

  const segmentosPorTrecho = new Map<string, HomeSegmentoResumo[]>();
  for (const s of segmentos) {
    const lista = segmentosPorTrecho.get(s.trecho_id) ?? [];
    lista.push({
      id: s.id,
      ordem: s.ordem,
      kmRefInicial: s.km_ref_inicial,
      kmRefFinal: s.km_ref_final,
      tipoPista: s.tipo_pista,
      previsaoDuplicacao: s.previsao_duplicacao,
      marginalSulExiste: s.marginal_sul_existe,
      marginalNorteExiste: s.marginal_norte_existe,
      previsaoMarginalSul: s.previsao_marginal_sul,
      previsaoMarginalNorte: s.previsao_marginal_norte,
    });
    segmentosPorTrecho.set(s.trecho_id, lista);
  }

  return (trechos ?? [])
    .filter(
      (t): t is typeof t & { latitude: number; longitude: number } =>
        typeof t.latitude === "number" && typeof t.longitude === "number"
    )
    .map((t) => ({
      id: t.id,
      rodovia: t.rodovia,
      tipo: isTrechoTipo(t.tipo) ? t.tipo : "linear",
      kmInicial: Number(t.km_inicial),
      kmFinal: t.km_final === null ? null : Number(t.km_final),
      latitude: t.latitude,
      longitude: t.longitude,
      segmentos: segmentosPorTrecho.get(t.id) ?? [],
    }));
}

/**
 * T-281 G / T-282: acessos da obra (bloco da home), a obra principal se a obra é um acesso com
 * principal, ou o pacote de acessos do trecho se é um acesso sem principal. `provisoria` = a
 * localização da obra ativa (acesso) ainda é provisória; cada linha de acesso traz a sua.
 */
export interface HomeAcessoLinha {
  id: string;
  nome: string;
  km: string | null;
  provisoria: boolean;
}

export interface HomeAcessos {
  acessos: HomeAcessoLinha[];
  principal: { id: string; nome: string } | null;
  /** Acesso do pacote do TH: rótulo ("Acessos do TH20"), código e os outros acessos do pacote. */
  pacote: { rotulo: string; codigo: string; irmaos: HomeAcessoLinha[] } | null;
  provisoria: boolean;
}

const HOME_ACESSOS_VAZIO: HomeAcessos = { acessos: [], principal: null, pacote: null, provisoria: false };

type FaixaRow = { ordem: number; rodovia: string; km_inicial: number; km_final: number };
type AcessoRow = {
  id: string;
  nome: string;
  localizacao_estado?: string | null;
  obra_faixa?: FaixaRow[] | null;
};
type ProprioRow = {
  obra_principal_id?: string | null;
  tipo_catalogo?: string | null;
  trecho_homogeneo_id?: string | null;
  localizacao_estado?: string | null;
  trecho_homogeneo?: { codigo: string } | { codigo: string }[] | null;
};

const COLUNAS_ACESSO_LISTA =
  "id, nome, obra_faixa(ordem, rodovia, km_inicial, km_final), localizacao_estado";

function linhaAcesso(a: AcessoRow): HomeAcessoLinha {
  const f = [...(a.obra_faixa ?? [])].sort((x, y) => x.ordem - y.ordem)[0];
  return { id: a.id, nome: a.nome, km: f ? faixaKmTexto(f, a.nome) : null, provisoria: a.localizacao_estado === "provisoria" };
}

/**
 * Sessão do usuário (RLS). Falha, inclusive migration 0166 ainda não aplicada (coluna ausente),
 * devolve vazio: a home só deixa de mostrar o bloco, nunca quebra.
 */
export async function getHomeAcessos(obraId: string): Promise<HomeAcessos> {
  try {
    const supabase = await createServerClient();
    const [proprio, lista] = await Promise.all([
      supabase
        .from("obra")
        .select("obra_principal_id, tipo_catalogo, trecho_homogeneo_id, localizacao_estado, trecho_homogeneo(codigo)")
        .eq("id", obraId)
        .maybeSingle(),
      supabase
        .from("obra")
        .select(COLUNAS_ACESSO_LISTA)
        .eq("obra_principal_id", obraId)
        .is("excluido_em", null)
        .order("nome"),
    ]);
    if (proprio.error) throw proprio.error;
    const eu = proprio.data as ProprioRow | null;
    const provisoria = eu?.localizacao_estado === "provisoria";
    if (eu?.obra_principal_id) {
      const { data, error } = await supabase.from("obra").select("id, nome").eq("id", eu.obra_principal_id).maybeSingle();
      if (error) throw error;
      return { ...HOME_ACESSOS_VAZIO, principal: data ? { id: data.id as string, nome: data.nome as string } : null, provisoria };
    }
    if (eu?.tipo_catalogo === "acessos" && eu.trecho_homogeneo_id) {
      const th = Array.isArray(eu.trecho_homogeneo) ? eu.trecho_homogeneo[0] : eu.trecho_homogeneo;
      if (!th?.codigo) return { ...HOME_ACESSOS_VAZIO, provisoria };
      // Pacote do trecho: acessos sem obra principal no mesmo TH (RLS do usuário), menos o próprio.
      const { data, error } = await supabase
        .from("obra")
        .select(COLUNAS_ACESSO_LISTA)
        .eq("trecho_homogeneo_id", eu.trecho_homogeneo_id)
        .eq("tipo_catalogo", "acessos")
        .is("obra_principal_id", null)
        .is("excluido_em", null)
        .order("nome");
      if (error) throw error;
      const irmaos = ((data ?? []) as unknown as AcessoRow[]).filter((a) => a.id !== obraId).map(linhaAcesso);
      return { ...HOME_ACESSOS_VAZIO, pacote: { rotulo: rotuloPacote(th.codigo), codigo: th.codigo, irmaos }, provisoria };
    }
    if (lista.error) throw lista.error;
    const acessos = ((lista.data ?? []) as unknown as AcessoRow[]).map(linhaAcesso);
    return { ...HOME_ACESSOS_VAZIO, acessos, provisoria };
  } catch (err) {
    logger.warn({ err }, "[home.acessos] leitura indisponível; home sem bloco de acessos");
    return HOME_ACESSOS_VAZIO;
  }
}
