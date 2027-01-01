/**
 * Queries das camadas de ENTIDADE do /mapas (T-154).
 *
 * Escopo (spec item 50): todos os projetos acessíveis ao usuário — derivado
 * de `listAccessibleObras` (padrão projeto_membership, lib/auth.ts). Jazidas
 * e laboratórios são tenant-scoped (RLS) e não pendem de projeto/obra.
 * "Trecho ativo/inativo" deriva de obra.status === "ativo" — sem coluna nova.
 */

import "server-only";
import { createServerClient } from "@/lib/supabase-server";
import { listAccessibleObras } from "@/lib/auth";
import { logger } from "@/lib/logger";
import { lerPaginado } from "@/lib/db/paginar";
import { LOTE_STATUS_BI } from "@/lib/bi/schema";
import { formatDecimal } from "@/lib/domain/format";
import { formatKm } from "@/lib/trecho/format";
import { TIPO_ROTULO } from "@/lib/sondagem/status";
import type { TipoSondagem } from "@/lib/domain/sondagem/nbr6484";
import { fimExclusivo, type JanelaResolvida } from "./janela";
import type {
  CamadaNcId,
  CamadasAnaliticasData,
  CamadasEntidadeData,
  PontoAplicacao,
  PontoCamada,
  PontoEnsaio,
  PontoNc,
  PontoNfe,
  PontoProducaoEtapa,
  PontoProducaoUsina,
  PontoRap,
} from "./types";

/**
 * Carrega todas as camadas de entidade de uma vez (a página /mapas é
 * server-rendered; `Promise.all` evita waterfall). Erros de query degradam
 * para lista vazia — mapa segue útil com as demais camadas.
 */
export async function loadCamadasEntidade(): Promise<CamadasEntidadeData> {
  const obrasAcessiveis = (await listAccessibleObras()) ?? [];
  const obraIds = obrasAcessiveis.map((o) => o.id);

  const [obras, trechos, jazidas, usinas, pilhas, laboratorios, sondagens] = await Promise.all([
    fetchObras(obraIds),
    fetchTrechos(obraIds),
    fetchJazidas(),
    fetchUsinas(obraIds),
    fetchPilhas(obraIds),
    fetchLaboratorios(),
    fetchSondagens(),
  ]);

  return {
    obras,
    // Split por obra.status: ativo = em execução; pausado/encerrado = inativo.
    trechos_ativos: trechos.filter((t) => t.obra_ativa).map((t) => pontoTrecho(t, "trechos_ativos")),
    trechos_inativos: trechos.filter((t) => !t.obra_ativa).map((t) => pontoTrecho(t, "trechos_inativos")),
    jazidas,
    usinas,
    pilhas_rap: pilhas,
    laboratorios,
    sondagens,
  };
}

interface TrechoComStatus extends PontoCamada {
  obra_ativa: boolean;
}

function pontoTrecho(
  t: TrechoComStatus,
  camada: "trechos_ativos" | "trechos_inativos"
): PontoCamada {
  const { obra_ativa: _obraAtiva, ...ponto } = t;
  return { ...ponto, camada };
}

async function fetchObras(obraIds: string[]): Promise<PontoCamada[]> {
  if (obraIds.length === 0) return [];
  const supabase = await createServerClient();
  const { data, error } = await supabase
    .from("obra")
    .select("id, nome, status, latitude, longitude, projeto:projeto_id(nome)")
    .in("id", obraIds)
    .is("excluido_em", null)
    .not("latitude", "is", null)
    .not("longitude", "is", null);

  if (error) {
    logger.warn({ err: error }, "[mapas.camadas fetchObras]");
    return [];
  }

  return (data ?? []).map((o) => {
    const projeto = (Array.isArray(o.projeto) ? o.projeto[0] : o.projeto) as
      | { nome: string }
      | null
      | undefined;
    return {
      id: o.id as string,
      camada: "obras" as const,
      label: o.nome as string,
      detalhe: [projeto?.nome ?? null, o.status ? `status: ${o.status}` : null]
        .filter(Boolean)
        .join(" · "),
      latitude: o.latitude as number,
      longitude: o.longitude as number,
      href: null,
    };
  });
}

async function fetchTrechos(obraIds: string[]): Promise<TrechoComStatus[]> {
  if (obraIds.length === 0) return [];
  const supabase = await createServerClient();
  const { data, error } = await supabase
    .from("trecho")
    .select(
      "id, rodovia, km_inicial, km_final, pista, latitude, longitude, obra:obra_id(status, nome)"
    )
    .in("obra_id", obraIds)
    .is("excluido_em", null)
    .not("latitude", "is", null)
    .not("longitude", "is", null);

  if (error) {
    logger.warn({ err: error }, "[mapas.camadas fetchTrechos]");
    return [];
  }

  return (data ?? []).map((t) => {
    const obra = (Array.isArray(t.obra) ? t.obra[0] : t.obra) as
      | { status: string | null; nome: string | null }
      | null
      | undefined;
    const km =
      t.km_inicial != null && t.km_final != null
        ? `km ${formatDecimal(t.km_inicial, 1)}–${formatDecimal(t.km_final, 1)}`
        : null;
    return {
      id: t.id as string,
      camada: "trechos_ativos" as const, // placeholder — reclassificado no split de loadCamadasEntidade
      label: [t.rodovia as string | null, km].filter(Boolean).join(" · ") || "Segmento",
      detalhe: obra?.nome ?? null,
      latitude: t.latitude as number,
      longitude: t.longitude as number,
      href: null,
      obra_ativa: obra?.status === "ativo",
    };
  });
}

async function fetchJazidas(): Promise<PontoCamada[]> {
  const supabase = await createServerClient();
  const { data, error } = await supabase
    .from("jazida")
    .select("id, nome_curto, codigo, municipio, uf, latitude, longitude")
    .is("excluido_em", null)
    .eq("ativo", true)
    .not("latitude", "is", null)
    .not("longitude", "is", null);

  if (error) {
    logger.warn({ err: error }, "[mapas.camadas fetchJazidas]");
    return [];
  }

  return (data ?? []).map((j) => ({
    id: j.id as string,
    camada: "jazidas" as const,
    label: (j.nome_curto as string | null) ?? (j.codigo as string | null) ?? "Jazida",
    detalhe: [j.codigo as string | null, [j.municipio as string | null, j.uf as string | null].filter(Boolean).join("/")]
      .filter(Boolean)
      .join(" · "),
    latitude: j.latitude as number,
    longitude: j.longitude as number,
    href: `/jazidas/${j.id}`,
  }));
}

async function fetchUsinas(obraIds: string[]): Promise<PontoCamada[]> {
  if (obraIds.length === 0) return [];
  const supabase = await createServerClient();
  const { data, error } = await supabase
    .from("usina")
    .select("id, nome_fantasia, razao_social, municipio, uf, latitude, longitude, usina_obra!inner(obra_id)")
    .in("usina_obra.obra_id", obraIds)
    .is("excluido_em", null)
    .not("latitude", "is", null)
    .not("longitude", "is", null);

  if (error) {
    logger.warn({ err: error }, "[mapas.camadas fetchUsinas]");
    return [];
  }

  return (data ?? []).map((u) => ({
    id: u.id as string,
    camada: "usinas" as const,
    label:
      (u.nome_fantasia as string | null) ||
      (u.razao_social as string | null) ||
      "Usina",
    detalhe: [u.municipio as string | null, u.uf as string | null].filter(Boolean).join("/"),
    latitude: u.latitude as number,
    longitude: u.longitude as number,
    href: `/usinas/${u.id}`,
  }));
}

async function fetchPilhas(obraIds: string[]): Promise<PontoCamada[]> {
  if (obraIds.length === 0) return [];
  const supabase = await createServerClient();
  const { data, error } = await supabase
    .from("estoque_pilha")
    .select("id, nome, latitude, longitude, obra:obra_id(nome)")
    .in("obra_id", obraIds)
    .is("excluido_em", null)
    .not("latitude", "is", null)
    .not("longitude", "is", null);

  if (error) {
    logger.warn({ err: error }, "[mapas.camadas fetchPilhas]");
    return [];
  }

  return (data ?? []).map((p) => {
    const obra = (Array.isArray(p.obra) ? p.obra[0] : p.obra) as { nome: string } | null | undefined;
    return {
      id: p.id as string,
      camada: "pilhas_rap" as const,
      label: (p.nome as string | null) ?? "Pilha de RAP",
      detalhe: obra?.nome ?? null,
      latitude: p.latitude as number,
      longitude: p.longitude as number,
      href: null,
    };
  });
}

/**
 * Camada analítica — bolha de produção por usina (T-155/T-156). Carrega o
 * evento bruto (1 lote = 1 registro), sem agregar: `agregarProducaoPorUsina`
 * soma por usina no client.
 *
 * T-49: o filtro de status estava AUSENTE aqui, enquanto o gráfico produzida ×
 * aplicada da `/usinas` (T-102) usa `LOTE_STATUS_BI`. A bolha contava lote
 * `rascunho` e `rejeitado` e divergia da mesma métrica na outra tela — dois
 * números para a mesma pergunta num painel gerencial. Alinhado ao filtro
 * conservador, que é a decisão validada end-to-end com o usuário no T-102.
 */
async function fetchCamadaProducaoUsinas(
  obraIds: string[],
  janela: JanelaResolvida
): Promise<PontoProducaoUsina[]> {
  if (obraIds.length === 0) return [];

  const supabase = await createServerClient();
  const { data, error } = await supabase
    .from("lote_usinagem")
    .select(
      "id, usina_id, quantidade_usinada_t, data_usinagem, usina:usina_id(nome_fantasia, razao_social, latitude, longitude)"
    )
    .in("obra_id", obraIds)
    .in("status", [...LOTE_STATUS_BI])
    .gte("data_usinagem", janela.inicio)
    .lte("data_usinagem", janela.fim)
    .not("usina_id", "is", null);

  if (error) {
    logger.warn({ err: error }, "[mapas.camadas fetchCamadaProducaoUsinas]");
    return [];
  }

  const pontos: PontoProducaoUsina[] = [];
  for (const l of data ?? []) {
    const usina = (Array.isArray(l.usina) ? l.usina[0] : l.usina) as
      | { nome_fantasia: string | null; razao_social: string | null; latitude: number | null; longitude: number | null }
      | null
      | undefined;
    if (usina?.latitude == null || usina?.longitude == null) continue;
    pontos.push({
      id: l.id as string,
      usinaId: l.usina_id as string,
      usinaNome: (usina.nome_fantasia || usina.razao_social || "Usina") as string,
      latitude: usina.latitude,
      longitude: usina.longitude,
      quantidadeT: l.quantidade_usinada_t as number,
      dataUsinagem: l.data_usinagem as string,
    });
  }
  return pontos;
}

async function fetchLaboratorios(): Promise<PontoCamada[]> {
  const supabase = await createServerClient();
  const { data, error } = await supabase
    .from("laboratorio")
    .select("id, nome, municipio, uf, latitude, longitude")
    .is("excluido_em", null)
    .eq("ativo", true)
    .not("latitude", "is", null)
    .not("longitude", "is", null);

  if (error) {
    logger.warn({ err: error }, "[mapas.camadas fetchLaboratorios]");
    return [];
  }

  return (data ?? []).map((l) => ({
    id: l.id as string,
    camada: "laboratorios" as const,
    label: l.nome as string,
    detalhe: [l.municipio as string | null, l.uf as string | null].filter(Boolean).join("/"),
    latitude: l.latitude as number,
    longitude: l.longitude as number,
    href: `/laboratorios/${l.id}`,
  }));
}

/* ---------------------------------------------------------------------------
 * T-156 resto + T-157 — as 6 camadas analíticas restantes. Mesmo contrato da
 * produção de usinas: evento bruto (1 registro = 1 linha, zero agregação
 * server-side), escopo = obras acessíveis, degradação silenciosa para [] por
 * camada. Agregação por bolha/pt de calor acontece client-side.
 *
 * Filtros de status conservadores (estilo T-102, decisão 2026-09-10):
 * aplicação só em_execucao+liberada; NF-e exclui rascunho; RAP e
 * producao_etapa excluem excluido_em; lote usa `LOTE_STATUS_BI` (corrigido no
 * T-49 — ver `fetchCamadaProducaoUsinas`). Ensaios não têm status/excluido_em.
 *
 * T-49 — RECORTE TEMPORAL NO SERVIDOR: até 2026-09-13 estas 7 queries não
 * tinham `.range()`, `.limit()` nem filtro de data — o filtro do T-155 era só
 * client-side, então toda carga da página trazia o histórico inteiro de todas
 * as obras acessíveis e serializava no payload RSC. Agora cada camada aplica a
 * janela no SEU campo de data canônico (documentado em `types.ts`), e a janela
 * sempre existe (`resolverJanela` nunca devolve limite aberto).
 *
 * `date` usa `gte`/`lte` (inclusive nas duas pontas); `timestamptz`
 * (`tarefa.criado_em`, `ensaio.data`) usa `gte`/`lt` com o dia seguinte —
 * `lte` contra `yyyy-mm-dd` compara com 00:00 e perderia o último dia inteiro
 * (mesmo padrão de `lib/bi/queries.ts`).
 * ------------------------------------------------------------------------- */

export async function loadCamadasAnaliticas(
  janela: JanelaResolvida
): Promise<CamadasAnaliticasData> {
  const obrasAcessiveis = (await listAccessibleObras()) ?? [];
  const obraIds = obrasAcessiveis.map((o) => o.id);

  const [
    producao_usinas,
    ncs,
    rap_patios,
    aplicacao_massa,
    nfe_usinas,
    producao_empreiteira,
    ensaios_laboratorio,
  ] = await Promise.all([
    fetchCamadaProducaoUsinas(obraIds, janela),
    fetchCamadaNcs(obraIds, janela),
    fetchCamadaRap(obraIds, janela),
    fetchCamadaAplicacao(obraIds, janela),
    fetchCamadaNfe(obraIds, janela),
    fetchCamadaProducaoEtapa(obraIds, janela),
    fetchCamadaEnsaios(obraIds, janela),
  ]);

  return {
    producao_usinas,
    ...ncs,
    rap_patios,
    aplicacao_massa,
    nfe_usinas,
    producao_empreiteira,
    ensaios_laboratorio,
  };
}

/** NCs por obra, separadas por situação numa consulta só — tarefa de origem 'nc'. Visibilidade segue a RLS de `tarefa`
 * (a mais restritiva do app: criador/admin/gestor/atribuído) — a camada
 * reflete o que o usuário já vê no resto do app. */
async function fetchCamadaNcs(
  obraIds: string[],
  janela: JanelaResolvida
): Promise<Record<CamadaNcId, PontoNc[]>> {
  const camadas: Record<CamadaNcId, PontoNc[]> = { ncs_tratamento: [], ncs_encerradas: [], ncs_canceladas: [] };
  if (obraIds.length === 0) return camadas;
  const supabase = await createServerClient();
  const { data, error } = await supabase
    .from("tarefa")
    .select("id, obra_id, criado_em, etapa_nc, obra:obra_id(nome, latitude, longitude)")
    .in("obra_id", obraIds)
    .eq("origem_tipo", "nc")
    .gte("criado_em", janela.inicio)
    .lt("criado_em", fimExclusivo(janela)) // timestamptz — ver cabeçalho
    .is("excluido_em", null);

  if (error) {
    logger.warn({ err: error }, "[mapas.camadas fetchCamadaNcs]");
    return camadas;
  }

  for (const t of data ?? []) {
    const obra = (Array.isArray(t.obra) ? t.obra[0] : t.obra) as
      | { nome: string | null; latitude: number | null; longitude: number | null }
      | null
      | undefined;
    if (obra?.latitude == null || obra?.longitude == null) continue;
    const camada: CamadaNcId =
      t.etapa_nc === "encerrada" ? "ncs_encerradas" : t.etapa_nc === "cancelada" ? "ncs_canceladas" : "ncs_tratamento";
    camadas[camada].push({
      id: t.id as string,
      obraId: (t as { obra_id?: string }).obra_id ?? t.id,
      obraNome: obra.nome ?? "Obra",
      latitude: obra.latitude,
      longitude: obra.longitude,
      criadoEm: t.criado_em as string,
    });
  }
  return camadas;
}

/** Fresado por pátio, em toneladas: `vw_rap_massa` (0265) + localização da pilha. A visão não tem chave para embutir a pilha. */
async function fetchCamadaRap(
  obraIds: string[],
  janela: JanelaResolvida
): Promise<PontoRap[]> {
  if (obraIds.length === 0) return [];
  const supabase = await createServerClient();
  const { data, error } = await supabase
    .from("vw_rap_massa")
    .select("id, pilha_id, data, massa_t")
    .eq("tipo", "fresagem")
    .in("obra_id", obraIds)
    .not("pilha_id", "is", null)
    .gte("data", janela.inicio)
    .lte("data", janela.fim);

  if (error) {
    logger.warn({ err: error }, "[mapas.camadas fetchCamadaRap]");
    return [];
  }

  const pilhaIds = [...new Set((data ?? []).map((r) => r.pilha_id as string))];
  if (pilhaIds.length === 0) return [];
  const { data: pilhas, error: erroPilhas } = await supabase.from("estoque_pilha").select("id, nome, latitude, longitude").in("id", pilhaIds);
  if (erroPilhas) logger.warn({ err: erroPilhas }, "[mapas.camadas fetchCamadaRap.pilhas]");
  const porId = new Map((pilhas ?? []).map((p) => [p.id as string, p]));

  const pontos: PontoRap[] = [];
  for (const r of data ?? []) {
    const patio = porId.get(r.pilha_id as string);
    if (patio?.latitude == null || patio?.longitude == null) continue;
    pontos.push({
      id: r.id as string,
      patioId: r.pilha_id as string,
      patioNome: patio.nome ?? "Pátio",
      latitude: patio.latitude,
      longitude: patio.longitude,
      massaT: Number(r.massa_t ?? 0),
      data: r.data as string,
    });
  }
  return pontos;
}

/** Aplicação de massa — só em_execucao/liberada (conservador T-102). */
async function fetchCamadaAplicacao(
  obraIds: string[],
  janela: JanelaResolvida
): Promise<PontoAplicacao[]> {
  if (obraIds.length === 0) return [];
  const supabase = await createServerClient();
  const { data, error } = await supabase
    .from("aplicacao_cbuq")
    .select("id, data_aplicacao, quantidade_t, trecho:trecho_id(latitude, longitude)")
    .in("obra_id", obraIds)
    .in("status", ["em_execucao", "liberada"])
    .gte("data_aplicacao", janela.inicio)
    .lte("data_aplicacao", janela.fim)
    .is("excluido_em", null);

  if (error) {
    logger.warn({ err: error }, "[mapas.camadas fetchCamadaAplicacao]");
    return [];
  }

  const pontos: PontoAplicacao[] = [];
  for (const a of data ?? []) {
    const trecho = (Array.isArray(a.trecho) ? a.trecho[0] : a.trecho) as
      | { latitude: number | null; longitude: number | null }
      | null
      | undefined;
    if (trecho?.latitude == null || trecho?.longitude == null) continue;
    pontos.push({
      id: a.id as string,
      latitude: trecho.latitude,
      longitude: trecho.longitude,
      quantidadeT: a.quantidade_t as number,
      dataAplicacao: a.data_aplicacao as string,
    });
  }
  return pontos;
}

/** Recebimento de insumos (NF-e) por usina — exclui rascunho (conservador T-102). */
async function fetchCamadaNfe(
  obraIds: string[],
  janela: JanelaResolvida
): Promise<PontoNfe[]> {
  if (obraIds.length === 0) return [];
  const supabase = await createServerClient();
  const { data, error } = await supabase
    .from("nota_fiscal")
    .select(
      "id, usina_id, data_nf, quantidade_t, usina:usina_id(nome_fantasia, razao_social, latitude, longitude)"
    )
    .in("obra_id", obraIds)
    .neq("status", "rascunho")
    .gte("data_nf", janela.inicio)
    .lte("data_nf", janela.fim)
    .not("usina_id", "is", null);

  if (error) {
    logger.warn({ err: error }, "[mapas.camadas fetchCamadaNfe]");
    return [];
  }

  const pontos: PontoNfe[] = [];
  for (const n of data ?? []) {
    const usina = (Array.isArray(n.usina) ? n.usina[0] : n.usina) as
      | { nome_fantasia: string | null; razao_social: string | null; latitude: number | null; longitude: number | null }
      | null
      | undefined;
    if (usina?.latitude == null || usina?.longitude == null) continue;
    pontos.push({
      id: n.id as string,
      usinaId: (n as { usina_id?: string }).usina_id ?? n.id,
      usinaNome: (usina.nome_fantasia || usina.razao_social || "Usina") as string,
      latitude: usina.latitude,
      longitude: usina.longitude,
      quantidadeT: n.quantidade_t as number,
      dataNf: n.data_nf as string,
    });
  }
  return pontos;
}

/**
 * Produção por empreiteira — 1 evento por etapa; a localização vem do TRECHO
 * onde a etapa foi executada (empreiteira não tem endereço). Data canônica =
 * mês de referência do período de medição (granularidade mensal).
 */
async function fetchCamadaProducaoEtapa(
  obraIds: string[],
  janela: JanelaResolvida
): Promise<PontoProducaoEtapa[]> {
  if (obraIds.length === 0) return [];
  const supabase = await createServerClient();
  const { data, error } = await supabase
    .from("producao_etapa")
    .select(
      "id, unidade, quantidade, trecho:trecho_id(latitude, longitude), periodo:periodo_medicao_id!inner(mes_referencia)"
    )
    .in("obra_id", obraIds)
    // `!inner` acima é o que permite filtrar pela coluna do embed. Ele também
    // descarta etapa sem período — o que o `if (!periodo?.mes_referencia)`
    // abaixo já fazia client-side, agora sem trafegar a linha.
    //
    // A data canônica é o MÊS de referência do período (1º dia do mês), não a
    // data de execução — então uma janela de 10-20/set NÃO pega o período de
    // setembro (mes_referencia = 01/set). Comportamento idêntico ao do filtro
    // client-side de hoje (`dentroDoFiltro(p.mesReferencia, ...)`); mantido de
    // propósito para o recorte no servidor não mudar o que a tela mostra.
    .gte("periodo.mes_referencia", janela.inicio)
    .lte("periodo.mes_referencia", janela.fim)
    .is("excluido_em", null);

  if (error) {
    logger.warn({ err: error }, "[mapas.camadas fetchCamadaProducaoEtapa]");
    return [];
  }

  const pontos: PontoProducaoEtapa[] = [];
  for (const e of data ?? []) {
    const trecho = (Array.isArray(e.trecho) ? e.trecho[0] : e.trecho) as
      | { latitude: number | null; longitude: number | null }
      | null
      | undefined;
    const periodo = (Array.isArray(e.periodo) ? e.periodo[0] : e.periodo) as
      | { mes_referencia: string | null }
      | null
      | undefined;
    if (trecho?.latitude == null || trecho?.longitude == null) continue;
    if (!periodo?.mes_referencia) continue;
    pontos.push({
      id: e.id as string,
      latitude: trecho.latitude,
      longitude: trecho.longitude,
      unidade: e.unidade as string,
      quantidade: e.quantidade as number,
      mesReferencia: periodo.mes_referencia,
    });
  }
  return pontos;
}

/** Ensaios por laboratório — ensaios sem laboratorio_id (FK T-72, sem
 * backfill) ficam fora da camada até serem re-vinculados. */
async function fetchCamadaEnsaios(
  obraIds: string[],
  janela: JanelaResolvida
): Promise<PontoEnsaio[]> {
  if (obraIds.length === 0) return [];
  const supabase = await createServerClient();
  const { data, error } = await supabase
    .from("ensaio")
    .select("id, laboratorio_id, data, laboratorio:laboratorio_id(nome, latitude, longitude)")
    .in("obra_id", obraIds)
    .gte("data", janela.inicio)
    .lt("data", fimExclusivo(janela)) // timestamptz — ver cabeçalho
    .not("laboratorio_id", "is", null);

  if (error) {
    logger.warn({ err: error }, "[mapas.camadas fetchCamadaEnsaios]");
    return [];
  }

  const pontos: PontoEnsaio[] = [];
  for (const e of data ?? []) {
    const lab = (Array.isArray(e.laboratorio) ? e.laboratorio[0] : e.laboratorio) as
      | { nome: string | null; latitude: number | null; longitude: number | null }
      | null
      | undefined;
    if (lab?.latitude == null || lab?.longitude == null) continue;
    pontos.push({
      id: e.id as string,
      laboratorioId: (e as { laboratorio_id?: string }).laboratorio_id ?? e.id,
      laboratorioNome: lab.nome ?? "Laboratório",
      latitude: lab.latitude,
      longitude: lab.longitude,
      data: e.data as string,
    });
  }
  return pontos;
}

/** Teto de páginas da leitura paginada (lib/db/paginar.ts: 500 linhas por página = 50 mil furos). */
const SONDAGENS_MAX_PAGINAS = 100;

/**
 * Camada "Sondagens" (T-193). Todos os furos que a RLS libera ao usuário (membro
 * do projeto; admin do tenant vê o tenant), sem filtrar por obra: o acervo é por
 * concessão. A posição vem de `geom` (GeoJSON no PostgREST). Pagina até a página
 * vazia avançando pelo que chegou; sem página vazia no teto, ou erro em qualquer
 * página, a camada inteira falha para [] (nunca um mapa com furos faltando).
 */
async function fetchSondagens(): Promise<PontoCamada[]> {
  const supabase = await createServerClient();
  const r = await lerPaginado<Record<string, unknown>>(
    () => supabase.from("sondagem").select("id, codigo, tipo, km, prof_final_m, geom").is("excluido_em", null),
    ["id"],
    { maxPaginas: SONDAGENS_MAX_PAGINAS }
  );
  // Mesmo padrão das outras camadas desta lista: falha loga e a camada vem vazia.
  if (!r.ok) {
    logger.warn({ err: r.error }, "[mapas.camadas fetchSondagens]");
    return [];
  }
  const linhas = r.rows;

  const pontos: PontoCamada[] = [];
  for (const s of linhas) {
    const c = (s.geom as { coordinates?: unknown } | null)?.coordinates;
    if (!Array.isArray(c) || typeof c[0] !== "number" || typeof c[1] !== "number") continue;
    const km = s.km == null ? null : Number(s.km);
    const prof = s.prof_final_m == null ? null : Number(s.prof_final_m);
    pontos.push({
      id: s.id as string,
      camada: "sondagens",
      label: s.codigo as string,
      detalhe:
        [
          TIPO_ROTULO[s.tipo as TipoSondagem] ?? (s.tipo as string | null),
          km !== null && Number.isFinite(km) ? `km ${formatKm(km)}` : null,
          prof !== null && Number.isFinite(prof) ? `${formatDecimal(prof, 2)} m` : null,
        ]
          .filter(Boolean)
          .join(" · ") || null,
      latitude: c[1],
      longitude: c[0],
      href: `/sondagens/${s.id}`,
    });
  }
  return pontos;
}
