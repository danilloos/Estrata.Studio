import "server-only";
import { createServerClient } from "@/lib/supabase-server";
import { logger } from "@/lib/logger";
import type { MarcoPlanilha } from "@/lib/domain/malha/planilha";
import { pendenciasDaAssinatura, pendenciasDaConcessao, type AssinaturaPendencias, type Pendencia } from "@/lib/domain/malha/pendencias";

/**
 * Leituras da malha para o wizard de implantação (T-169 f3). Tudo pelo client
 * RLS — quem não enxerga a concessão recebe malha vazia.
 */

export interface ResumoRodovia {
  rodovia: string;
  marcos: number;
  kmMin: number;
  kmMax: number;
}

export interface ResumoMalha {
  total: number;
  porRodovia: ResumoRodovia[];
  /**
   * `rodovia|km` de todos os marcos já gravados. O cliente cruza com o
   * arquivo para listar, ANTES de confirmar, os marcos que não vieram no
   * arquivo e serão mantidos (§3.1).
   */
  enderecos: string[];
}

/** Teto do PostgREST por requisição (max_rows padrão do Supabase). */
const PAGINA = 1000;

/**
 * Lê todas as páginas de uma consulta ordenada — o PostgREST devolve no
 * máximo `PAGINA` linhas por requisição e a malha passa de 5 mil marcos.
 * Erro no meio devolve `null`: malha pela metade não pode virar diff nem
 * export silenciosamente incompletos.
 */
async function lerTodasAsPaginas<T>(
  consulta: (desde: number, ate: number) => PromiseLike<{ data: unknown[] | null; error: unknown }>,
  contexto: string
): Promise<T[] | null> {
  const todas: T[] = [];
  for (let desde = 0; ; desde += PAGINA) {
    const { data, error } = await consulta(desde, desde + PAGINA - 1);
    if (error || !data) {
      logger.warn({ err: error }, contexto);
      return null;
    }
    todas.push(...(data as T[]));
    if (data.length < PAGINA) return todas;
  }
}

export async function resumoMalha(projetoId: string): Promise<ResumoMalha> {
  const supabase = await createServerClient();
  const brutas =
    (await lerTodasAsPaginas<{ rodovia: string; km: number | string }>(
      (desde, ate) =>
        supabase
          .from("malha_marco")
          .select("rodovia, km")
          .eq("projeto_id", projetoId)
          .order("rodovia")
          .order("km")
          .range(desde, ate),
      "[malha.resumoMalha]"
    )) ?? [];
  const linhas = brutas.map((l) => ({ rodovia: l.rodovia, km: Number(l.km) }));

  const porRodovia = new Map<string, ResumoRodovia>();
  for (const { rodovia, km } of linhas) {
    const r = porRodovia.get(rodovia);
    if (r) {
      r.marcos += 1;
      r.kmMax = Math.max(r.kmMax, km);
      r.kmMin = Math.min(r.kmMin, km);
    } else {
      porRodovia.set(rodovia, { rodovia, marcos: 1, kmMin: km, kmMax: km });
    }
  }

  return {
    total: linhas.length,
    porRodovia: [...porRodovia.values()],
    enderecos: linhas.map((l) => `${l.rodovia}|${l.km}`),
  };
}

/** Marco completo, no formato da planilha (f4) + id para gravar o diff. */
export interface MarcoCompleto extends MarcoPlanilha {
  id: string;
}

interface LinhaMarco {
  id: string;
  rodovia: string;
  uf: string;
  km: number | string;
  rodovia_coincidente: string | null;
  km_coincidente: number | string | null;
  // Colunas geradas de `geom` (mig 0083) — pedir `geom` aqui faria o
  // PostgREST serializar GeoJSON, ~900 ms por página numa malha de concessão grande.
  longitude: number;
  latitude: number;
  atributos: MarcoPlanilha["atributos"];
  extras: MarcoPlanilha["extras"];
}

/** Toda a malha da concessão, pela RLS. `null` = leitura falhou (não use pela metade). */
export async function lerMarcosCompletos(projetoId: string): Promise<MarcoCompleto[] | null> {
  const supabase = await createServerClient();
  const linhas = await lerTodasAsPaginas<LinhaMarco>(
    (desde, ate) =>
      supabase
        .from("malha_marco")
        .select("id, rodovia, uf, km, rodovia_coincidente, km_coincidente, longitude, latitude, atributos, extras")
        .eq("projeto_id", projetoId)
        .order("rodovia")
        .order("km")
        .range(desde, ate),
    "[malha.lerMarcosCompletos]"
  );
  return (
    linhas?.map((l) => ({
      id: l.id,
      rodovia: l.rodovia,
      uf: l.uf,
      // numeric pode chegar como string no PostgREST.
      km: Number(l.km),
      rodovia_coincidente: l.rodovia_coincidente,
      km_coincidente: l.km_coincidente === null ? null : Number(l.km_coincidente),
      lon: l.longitude,
      lat: l.latitude,
      atributos: l.atributos ?? {},
      extras: l.extras ?? {},
    })) ?? null
  );
}

// ---------------------------------------------------------------------------
// Etapa Lotes (T-169 f5)
// ---------------------------------------------------------------------------

export interface FaixaDoLote {
  id: string;
  rodovia: string;
  km_inicial: number;
  km_final: number;
}

export interface LoteComFaixas {
  id: string;
  codigo: string;
  descricao: string;
  faixas: FaixaDoLote[];
}

/** Lotes da concessão com suas fatias de malha, em ordem de código. */
export async function listLotesComFaixas(projetoId: string): Promise<LoteComFaixas[]> {
  return (await lerLotesComFaixas(projetoId)) ?? [];
}

/** `null` = leitura falhou (T-168b §4: erro não pode virar "sem lotes"). */
async function lerLotesComFaixas(projetoId: string): Promise<LoteComFaixas[] | null> {
  const supabase = await createServerClient();
  // Embed pelo NOME da tabela: com FK composta, o embed por coluna
  // (`lote_faixa:lote_concessao_id(...)`) falha com PGRST200 — lição T-166.
  const { data, error } = await supabase
    .from("lote_concessao")
    .select("id, codigo, descricao, lote_faixa(id, rodovia, km_inicial, km_final)")
    .eq("projeto_id", projetoId)
    .is("excluido_em", null)
    .order("codigo");
  if (error || !data) {
    if (error) logger.warn({ err: error, projetoId }, "[malha.listLotesComFaixas]");
    return null;
  }
  return (data as unknown as (Omit<LoteComFaixas, "faixas"> & { lote_faixa: FaixaDoLote[] })[]).map((l) => ({
    id: l.id,
    codigo: l.codigo,
    descricao: l.descricao,
    faixas: l.lote_faixa
      .map((f) => ({ ...f, km_inicial: Number(f.km_inicial), km_final: Number(f.km_final) }))
      .sort((a, b) => a.rodovia.localeCompare(b.rodovia) || a.km_inicial - b.km_inicial),
  }));
}

export interface MarcoParticao {
  rodovia: string;
  km: number;
  rodovia_coincidente: string | null;
  km_coincidente: number | null;
  lon: number;
  lat: number;
}

/** Endereços + posição de todos os marcos — insumo de verificarParticao e do mapa. */
export async function lerMarcosParaParticao(projetoId: string): Promise<MarcoParticao[]> {
  return (await lerMarcosOuNull(projetoId)) ?? [];
}

/** `null` = leitura falhou (T-168b §4: erro não pode virar "sem malha"). */
async function lerMarcosOuNull(projetoId: string): Promise<MarcoParticao[] | null> {
  const supabase = await createServerClient();
  const linhas = await lerTodasAsPaginas<{
    rodovia: string;
    km: number | string;
    rodovia_coincidente: string | null;
    km_coincidente: number | string | null;
    longitude: number;
    latitude: number;
  }>(
    (desde, ate) =>
      supabase
        .from("malha_marco")
        .select("rodovia, km, rodovia_coincidente, km_coincidente, longitude, latitude")
        .eq("projeto_id", projetoId)
        .order("rodovia")
        .order("km")
        .range(desde, ate),
    "[malha.lerMarcosParaParticao]"
  );
  if (!linhas) return null;
  return linhas.map((l) => ({
    rodovia: l.rodovia,
    km: Number(l.km),
    rodovia_coincidente: l.rodovia_coincidente,
    km_coincidente: l.km_coincidente === null ? null : Number(l.km_coincidente),
    lon: l.longitude,
    lat: l.latitude,
  }));
}

// ---------------------------------------------------------------------------
// Etapa Obras (T-169 f6)
// ---------------------------------------------------------------------------

export interface FaixaDaObra {
  id: string;
  ordem: number;
  rodovia: string;
  km_inicial: number;
  km_final: number;
  sentido: string | null;
}

export interface TrechoDaObra {
  id: string;
  rodovia: string;
  km_inicial: number;
  km_final: number | null;
  sentido: string | null;
}

export interface ObraComFaixas {
  id: string;
  nome: string;
  codigo: string | null;
  tipo_catalogo: string | null;
  tipo_cliente_id: string | null;
  tipo_cliente_nome: string | null;
  ano_concessao: number | null;
  lote_concessao_id: string | null;
  faixas: FaixaDaObra[];
  /** Segmentos (`trecho`) da obra — etapa Segmentos/Revisão (f7). */
  trechos: TrechoDaObra[];
}

interface LinhaObra {
  id: string;
  nome: string;
  codigo: string | null;
  tipo_catalogo: string | null;
  tipo_cliente_id: string | null;
  tipo_obra_cliente: { nome: string }[] | null;
  ano_concessao: number | string | null;
  lote_concessao_id: string | null;
  obra_faixa: {
    id: string;
    ordem: number;
    rodovia: string;
    km_inicial: number | string;
    km_final: number | string;
    sentido: string | null;
  }[];
  trecho: {
    id: string;
    rodovia: string;
    km_inicial: number | string;
    km_final: number | string | null;
    sentido: string | null;
  }[] | null;
}

/**
 * Obras da concessão com suas faixas e segmentos, para as etapas
 * Obras/Segmentos/Revisão. Os embeds vão PELO NOME da tabela: `obra_faixa` é
 * FK composta (PGRST200 se embutir por coluna — lição T-166) e
 * `tipo_obra_cliente`/`trecho` acompanham o mesmo padrão.
 */
export async function listObrasComFaixas(projetoId: string): Promise<ObraComFaixas[]> {
  return (await lerObrasComFaixas(projetoId)) ?? [];
}

/** `null` = leitura falhou (T-168b §4: erro não pode virar "sem obras"). */
async function lerObrasComFaixas(projetoId: string): Promise<ObraComFaixas[] | null> {
  const supabase = await createServerClient();
  const { data, error } = await supabase
    .from("obra")
    .select(
      "id, nome, codigo, tipo_catalogo, tipo_cliente_id, tipo_obra_cliente(nome), ano_concessao, lote_concessao_id, obra_faixa(id, ordem, rodovia, km_inicial, km_final, sentido), trecho(id, rodovia, km_inicial, km_final, sentido)"
    )
    .eq("projeto_id", projetoId)
    .is("excluido_em", null)
    // Segmento arquivado (soft-delete) some da lista — filtra só o embed.
    .is("trecho.excluido_em", null)
    .order("criado_em");
  if (error || !data) {
    if (error) logger.warn({ err: error, projetoId }, "[malha.listObrasComFaixas]");
    return null;
  }
  return (data as unknown as LinhaObra[]).map((o) => ({
    id: o.id,
    nome: o.nome,
    codigo: o.codigo,
    tipo_catalogo: o.tipo_catalogo,
    tipo_cliente_id: o.tipo_cliente_id,
    tipo_cliente_nome: o.tipo_obra_cliente?.[0]?.nome ?? null,
    ano_concessao: o.ano_concessao === null ? null : Number(o.ano_concessao),
    lote_concessao_id: o.lote_concessao_id,
    faixas: o.obra_faixa
      .map((f) => ({
        id: f.id,
        ordem: f.ordem,
        rodovia: f.rodovia,
        km_inicial: Number(f.km_inicial),
        km_final: Number(f.km_final),
        sentido: f.sentido,
      }))
      .sort((a, b) => a.ordem - b.ordem || a.km_inicial - b.km_inicial),
    trechos: (o.trecho ?? [])
      .map((t) => ({
        id: t.id,
        rodovia: t.rodovia,
        km_inicial: Number(t.km_inicial),
        km_final: t.km_final === null ? null : Number(t.km_final),
        sentido: t.sentido,
      }))
      .sort((a, b) => a.km_inicial - b.km_inicial),
  }));
}

export interface TipoObraCliente {
  id: string;
  codigo: string;
  nome: string;
  familia: string;
}

/** Tipos próprios do cliente do tenant corrente (RLS filtra tenant + soft-delete). */
export async function listTiposObraCliente(): Promise<TipoObraCliente[]> {
  const supabase = await createServerClient();
  const { data, error } = await supabase
    .from("tipo_obra_cliente")
    .select("id, codigo, nome, familia")
    .is("excluido_em", null)
    .order("nome");
  if (error || !data) {
    if (error) logger.warn({ err: error }, "[malha.listTiposObraCliente]");
    return [];
  }
  return data as TipoObraCliente[];
}

// ---------------------------------------------------------------------------
// Pendências de implantação (T-168b)
// ---------------------------------------------------------------------------

export type PendenciasConcessao =
  | { id: string; nome: string; verificado: true; pendencias: Pendencia[] }
  | { id: string; nome: string; verificado: false };

/**
 * Pendências de configuração de cada concessão visível pela RLS, para a visão
 * geral do /admin. SPECS §T-168b §4: falha de leitura NUNCA vira pendência
 * falsa — uma concessão cuja malha, lotes ou obras não puderam ser lidos sai
 * como `verificado: false`, nunca como "sem malha" (o erro de leitura não
 * pode ser confundido com ausência de dado). Pela mesma regra, falha na
 * leitura de `projeto` devolve `null`, nunca lista vazia (T-192a).
 */
export async function pendenciasDeImplantacao(): Promise<PendenciasConcessao[] | null> {
  // Lê `projeto` direto (RLS): concessão encerrada ou excluída não tem implantação a cobrar.
  const supabase = await createServerClient();
  const { data, error } = await supabase.from("projeto").select("id, nome, status, excluido_em").order("nome");
  if (error || !data) {
    if (error) logger.warn({ err: error }, "[malha.pendenciasDeImplantacao] projetos");
    return null;
  }
  const concessoes = (data as unknown as { id: string; nome: string; status: string; excluido_em: string | null }[]).filter(
    (c) => c.status !== "encerrado" && c.excluido_em === null
  );
  // 0259: uma leitura só para todas as concessões. Se ela falha, nenhuma sai como "completa".
  const assinatura = await supabase.rpc("assinatura_pendencias");
  if (assinatura.error) logger.warn({ err: assinatura.error }, "[malha.pendenciasDeImplantacao] assinatura");
  const daAssinatura = assinatura.error ? null : ((assinatura.data ?? []) as unknown as AssinaturaPendencias[]);
  return Promise.all(
    concessoes.map(async ({ id, nome }): Promise<PendenciasConcessao> => {
      try {
        const [marcos, lotes, obras] = await Promise.all([
          lerMarcosOuNull(id),
          lerLotesComFaixas(id),
          lerObrasComFaixas(id),
        ]);
        if (!marcos || !lotes || !obras || !daAssinatura) {
          logger.warn({ projetoId: id }, "[malha.pendenciasDeImplantacao] leitura falhou");
          return { id, nome, verificado: false };
        }
        const pendencias = [
          ...pendenciasDaConcessao({ marcos, lotes, obras }),
          ...pendenciasDaAssinatura(daAssinatura.find((l) => l.projeto_id === id)),
        ];
        return { id, nome, verificado: true, pendencias };
      } catch (err) {
        // Uma concessão que explode não derruba as demais: fica "não verificada".
        logger.error({ err, projetoId: id }, "[malha.pendenciasDeImplantacao] exceção");
        return { id, nome, verificado: false };
      }
    })
  );
}

/** A rodovia vale se for endereço principal OU coincidente de algum marco da concessão. */
export async function rodoviaExisteNaMalha(
  supabase: Awaited<ReturnType<typeof createServerClient>>,
  projetoId: string,
  rodovia: string
): Promise<boolean> {
  for (const coluna of ["rodovia", "rodovia_coincidente"]) {
    const { data } = await supabase
      .from("malha_marco")
      .select("id")
      .eq("projeto_id", projetoId)
      .eq(coluna, rodovia)
      .limit(1);
    if (data && data.length > 0) return true;
  }
  return false;
}
