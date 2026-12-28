import "server-only";
import { listAccessibleObras, type ObraSummary } from "@/lib/auth";
import { tipoObraPorChave } from "@/lib/domain/malha/tipos_obra";
import { classificarErroBanco } from "@/lib/db/erro";
import type { LadoPistaNova } from "@/lib/domain/obra/estilo_linha";
import { ehLocalizacaoAcesso } from "@/lib/domain/obra/localizacao";
import { normalizarSituacao, type FaixaEscolha, type ObraEscolha } from "@/lib/domain/obra/escolha";
import type { FaixaTh, LoteNivel, NiveisEscolha, ProjetoNivel, ThNivel } from "@/lib/domain/obra/hierarquia";
import { logger } from "@/lib/logger";
import { createServerClient } from "@/lib/supabase-server";

interface LinhaFaixaGeo {
  id: string; ordem: number; rodovia: string;
  km_inicial: number | string; km_final: number | string;
  sentido: string | null; geom_linha: unknown;
}
export interface LinhaObraGeo {
  id: string; status: unknown; geom: unknown;
  tipo_catalogo?: string | null;
  tipo_detalhe?: string | null;
  th_principal?: string | null;
  lote_concessao_id?: string | null;
  trecho_homogeneo_id?: string | null;
  obra_principal_id?: string | null;
  lado_pista_nova?: string | null;
  localizacao_estado?: string | null;
  tipo_obra_cliente?: { nome: string } | { nome: string }[] | null;
  obra_faixa: LinhaFaixaGeo[] | null;
}

const ehPar = (c: unknown): c is [number, number] =>
  Array.isArray(c) && c.length >= 2 && typeof c[0] === "number" && typeof c[1] === "number";

function pontoDe(geo: unknown): [number, number] | null {
  const g = geo as { type?: string; coordinates?: unknown } | null;
  return g?.type === "Point" && ehPar(g.coordinates) ? [g.coordinates[0], g.coordinates[1]] : null;
}
function linhaDe(geo: unknown): [number, number][] | null {
  const g = geo as { type?: string; coordinates?: unknown } | null;
  if (g?.type !== "LineString" || !Array.isArray(g.coordinates)) return null;
  const pts = g.coordinates.filter(ehPar).map((c): [number, number] => [c[0], c[1]]);
  return pts.length >= 2 ? pts : null;
}

const ladoDe = (v: unknown): LadoPistaNova | null => (v === "direito" || v === "esquerdo" ? v : null);

function tipoRotuloDe(linha: LinhaObraGeo | undefined): string | null {
  if (!linha) return null;
  const doCatalogo = linha.tipo_catalogo ? tipoObraPorChave(linha.tipo_catalogo)?.rotulo : undefined;
  const cliente = Array.isArray(linha.tipo_obra_cliente) ? linha.tipo_obra_cliente[0] : linha.tipo_obra_cliente;
  return doCatalogo ?? cliente?.nome ?? null;
}

export function montarObraEscolha(resumo: ObraSummary, linha: LinhaObraGeo | undefined): ObraEscolha {
  const faixas: FaixaEscolha[] = [...(linha?.obra_faixa ?? [])]
    .sort((a, b) => a.ordem - b.ordem)
    .map((f) => ({
      id: f.id, rodovia: f.rodovia, km_inicial: Number(f.km_inicial), km_final: Number(f.km_final),
      sentido: f.sentido, linha: linhaDe(f.geom_linha),
    }));
  const estadoLoc = linha?.localizacao_estado;
  return {
    id: resumo.id, nome: resumo.nome, codigo: resumo.codigo, role: resumo.role,
    situacao: linha ? normalizarSituacao(linha.status) : "ativo",
    projeto_id: resumo.projeto_id, projeto_nome: resumo.projeto_nome,
    ponto: pontoDe(linha?.geom), faixas, tipo_rotulo: tipoRotuloDe(linha), tipo_detalhe: linha?.tipo_detalhe ?? null, tipo_chave: linha?.tipo_catalogo ?? null, th_principal: linha?.th_principal ?? null,
    lote_id: linha?.lote_concessao_id ?? null, th_id: linha?.trecho_homogeneo_id ?? null,
    principal_id: linha?.obra_principal_id ?? null,
    lado_pista_nova: ladoDe(linha?.lado_pista_nova),
    localizacao: ehLocalizacaoAcesso(estadoLoc) ? estadoLoc : null,
  };
}

const COLUNAS_T281 = "lote_concessao_id, trecho_homogeneo_id, obra_principal_id, lado_pista_nova";
/** Colunas mais novas: estado da localização do acesso (0171) e tipo detalhado (0239). */
const COLUNAS_T282 = "localizacao_estado, tipo_detalhe";
const COLUNAS_OBRA =
  "id, status, geom, " + COLUNAS_T281 + ", " + COLUNAS_T282 + ", tipo_catalogo, th_principal, tipo_obra_cliente(nome), obra_faixa(id, ordem, rodovia, km_inicial, km_final, sentido, geom_linha)";

/**
 * Obras acessíveis com situação e geometria, para `/obras` (T-207).
 * Acesso e papel vêm de `listAccessibleObras` (regra única); a 2ª leitura só
 * acrescenta situação/geometria e passa pelo RLS do usuário. Filtra por
 * concessão (poucos ids): uma lista de centenas de UUIDs estoura a URL do
 * PostgREST; linhas de obras fora dos resumos são ignoradas no Map. Embed pelo NOME
 * da tabela — `obra_faixa` é FK composta (lição T-166).
 * `null` = sem sessão; lista vazia = sem obras.
 */
export async function carregarObrasParaEscolha(): Promise<ObraEscolha[] | null> {
  const resumos = await listAccessibleObras();
  if (resumos === null) return null;
  if (resumos.length === 0) return [];

  const supabase = await createServerClient();
  const projetos = [...new Set(resumos.map((r) => r.projeto_id))];
  const ler = (colunas: string) =>
    supabase.from("obra").select(colunas).in("projeto_id", projetos).is("excluido_em", null);
  let { data, error } = await ler(COLUNAS_OBRA);
  // T-211/T-281/T-282: o app pode subir antes das migrations 0110 (th_principal), 0166 (lote, TH,
  // principal, lado) e 0171 (localização). Cada releitura tira o grupo mais novo; sem elas, a tela
  // ficaria sem faixas, tipo e situação de todas as obras.
  const semT282 = COLUNAS_OBRA.replace(` ${COLUNAS_T282},`, "");
  if (error) ({ data, error } = await ler(semT282));
  if (error) ({ data, error } = await ler(semT282.replace(" th_principal,", "").replace(` ${COLUNAS_T281},`, "")));
  if (error) logger.warn({ err: error, classe: classificarErroBanco(error) }, "[obra.escolha] carregarObrasParaEscolha");

  const porId = new Map(((data ?? []) as unknown as LinhaObraGeo[]).map((l) => [l.id, l]));
  return resumos
    .map((r) => montarObraEscolha(r, porId.get(r.id)))
    .sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));
}

const NIVEIS_VAZIOS = (): NiveisEscolha => ({ projetos: [], lotes: [], ths: [] });
// Tabela, coluna ou relação ainda inexistente (app subiu antes da migration 0166).
const AUSENTE = new Set(["42P01", "42703", "PGRST200", "PGRST204", "PGRST205"]);
const faixaTh = (f: { rodovia: string; km_inicial: number | string; km_final: number | string }): FaixaTh =>
  ({ rodovia: f.rodovia, km_inicial: Number(f.km_inicial), km_final: Number(f.km_final) });
const multiLinhaDe = (geo: unknown): GeoJSON.MultiLineString | null => {
  const g = geo as { type?: string; coordinates?: unknown } | null;
  return g?.type === "MultiLineString" && Array.isArray(g.coordinates) ? (g as GeoJSON.MultiLineString) : null;
};

/**
 * Níveis concessão -> lote -> trecho homogêneo para `/obras` (T-281). Três leituras
 * pelo RLS do usuário; devolve UM objeto novo por chamada (`agruparNiveis` guarda cache
 * por identidade, então quem chama deve repassá-lo sem recriar). Migration pendente =
 * níveis vazios (a tela mostra a lista plana de hoje); erro real = aviso no log + vazio.
 */
export async function carregarNiveisParaEscolha(projetos: string[]): Promise<NiveisEscolha> {
  if (projetos.length === 0) return NIVEIS_VAZIOS();
  const supabase = await createServerClient();
  const [p, l, t] = await Promise.all([
    supabase.from("projeto").select("id, rotulo_lote").in("id", projetos),
    supabase.from("lote_concessao").select("id, codigo, descricao, projeto_id").in("projeto_id", projetos).is("excluido_em", null),
    supabase.from("trecho_homogeneo")
      .select("id, codigo, projeto_id, lote_concessao_id, ordem, extensao_km, geom_desenho, trecho_homogeneo_faixa(rodovia, km_inicial, km_final)")
      .in("projeto_id", projetos).eq("na_malha", true),
  ]);
  const erros = [p.error, l.error, t.error].filter((e) => e != null);
  if (erros.length > 0) {
    const real = erros.filter((e) => !AUSENTE.has(String((e as { code?: string }).code)));
    if (real.length > 0) logger.warn({ err: real[0], classe: classificarErroBanco(real[0]!) }, "[obra.escolha] carregarNiveisParaEscolha");
    return NIVEIS_VAZIOS();
  }
  return {
    projetos: ((p.data ?? []) as unknown as ProjetoNivel[]).map((x) => ({ id: x.id, rotulo_lote: x.rotulo_lote })),
    lotes: ((l.data ?? []) as unknown as LoteNivel[]).map((x) => ({ id: x.id, codigo: x.codigo, descricao: x.descricao ?? null, projeto_id: x.projeto_id })),
    ths: ((t.data ?? []) as unknown as (Omit<ThNivel, "linha" | "faixas" | "extensao_km"> & {
      extensao_km: number | string | null; geom_desenho: unknown;
      trecho_homogeneo_faixa: { rodovia: string; km_inicial: number | string; km_final: number | string }[] | null;
    })[]).map((x) => ({
      id: x.id, codigo: x.codigo, projeto_id: x.projeto_id, lote_concessao_id: x.lote_concessao_id ?? null,
      ordem: x.ordem, extensao_km: x.extensao_km === null ? null : Number(x.extensao_km),
      linha: multiLinhaDe(x.geom_desenho), faixas: (x.trecho_homogeneo_faixa ?? []).map(faixaTh),
    })),
  };
}
