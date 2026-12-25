import "server-only";
import { createServerClient } from "@/lib/supabase-server";
import { logger } from "@/lib/logger";
import { classificarErroBanco } from "@/lib/db/erro";
import { PASSO_PERFIL_M, RAIO_PERFIL_M } from "@/lib/domain/cadastro/perfil_superficie";
import { SUPERFICIE_SQLSTATE } from "./schema";

/** SQLSTATE 54000 (program_limit_exceeded): a seção passou do teto de pontos. Fica aqui porque `schema.ts` não o lista. */
const SQLSTATE_SECAO_GRANDE = "54000";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const RECUSA = { ok: false, motivo: "parametro_invalido" } as const;
/** Número finito; o opcional só vale quando informado. */
const finito = (x: number | undefined) => x === undefined || Number.isFinite(x);

export type MotivoLeitura = "sem_acesso" | "parametro_invalido" | "grande_demais" | "funcao_inexistente" | "outro";

function motivoDe(err: { code?: string | null; message?: string | null }): MotivoLeitura {
  if (err.code === SUPERFICIE_SQLSTATE.parametroInvalido) return "parametro_invalido";
  if (err.code === SQLSTATE_SECAO_GRANDE) return "grande_demais";
  const tipo = classificarErroBanco(err);
  if (tipo === "rls") return "sem_acesso";
  if (tipo === "funcao_inexistente") return "funcao_inexistente";
  return "outro";
}

/** Cota medida mais próxima do ponto. Sem ponto no raio: `achou` falso e os demais campos nulos (menos datum e versão). */
export interface CotaNoPonto {
  achou: boolean;
  cotaM: number | null;
  norteM: number | null;
  lesteM: number | null;
  distanciaM: number | null;
  nNoLugar: number | null;
  cotaMinM: number | null;
  cotaMaxM: number | null;
  arquivoId: string | null;
  datumVertical: string;
  dtLevantamento: string | null;
  versao: number;
}

export interface PontoDaSecao {
  distanciaEixoM: number;
  afastamentoM: number;
  cotaM: number;
  norteM: number;
  lesteM: number;
  arquivoId: string;
}

export type ResultadoCota = { ok: true; cota: CotaNoPonto } | { ok: false; motivo: MotivoLeitura };
export type ResultadoSecao = { ok: true; pontos: PontoDaSecao[] } | { ok: false; motivo: MotivoLeitura };

interface LinhaCota {
  achou: boolean; cota_m: number | null; norte_m: number | null; leste_m: number | null; distancia_m: number | null;
  n_no_lugar: number | null; cota_min_m: number | null; cota_max_m: number | null; arquivo_id: string | null;
  datum_vertical: string; dt_levantamento: string | null; versao: number;
}
interface LinhaSecao {
  distancia_eixo_m: number; afastamento_m: number; cota_m: number; norte_m: number; leste_m: number; arquivo_id: string;
}

/** Cota no ponto (norte, leste em metros, no SRID da superfície). `raioM` omitido vale o padrão do banco (5 m). */
export async function cotaNoPonto(superficieId: string, norte: number, leste: number, raioM?: number): Promise<ResultadoCota> {
  if (!UUID.test(superficieId) || !Number.isFinite(norte) || !Number.isFinite(leste) || !finito(raioM)) return RECUSA;
  const supabase = await createServerClient();
  const args: Record<string, unknown> = { p_superficie: superficieId, p_norte: norte, p_leste: leste };
  if (raioM !== undefined) args.p_raio_m = raioM;
  const { data, error } = await supabase.rpc("superficie_cota_no_ponto", args);
  const l = (data as LinhaCota[] | null)?.[0];
  if (error || !l) {
    if (error) logger.warn({ err: error }, "[cadastro.cotaNoPonto]");
    return { ok: false, motivo: error ? motivoDe(error) : "outro" };
  }
  return {
    ok: true,
    cota: {
      achou: l.achou, cotaM: l.cota_m, norteM: l.norte_m, lesteM: l.leste_m, distanciaM: l.distancia_m, nNoLugar: l.n_no_lugar,
      cotaMinM: l.cota_min_m, cotaMaxM: l.cota_max_m, arquivoId: l.arquivo_id, datumVertical: l.datum_vertical,
      dtLevantamento: l.dt_levantamento, versao: l.versao,
    },
  };
}

export interface ParamsSecao {
  superficieId: string;
  eixoId: string;
  trechoSnv: string;
  kmSnv: number;
  esquerdaM?: number;
  direitaM?: number;
  faixaM?: number;
}

/** Pontos medidos da seção no km, em faixa em torno da perpendicular ao eixo. Distância negativa = esquerda. */
export async function secaoNoKm(p: ParamsSecao): Promise<ResultadoSecao> {
  if (!UUID.test(p.superficieId) || !UUID.test(p.eixoId) || !Number.isFinite(p.kmSnv) || !finito(p.esquerdaM) || !finito(p.direitaM) || !finito(p.faixaM)) return RECUSA;
  const supabase = await createServerClient();
  const args: Record<string, unknown> = { p_superficie: p.superficieId, p_eixo: p.eixoId, p_trecho_snv: p.trechoSnv, p_km_snv: p.kmSnv };
  if (p.esquerdaM !== undefined) args.p_esquerda_m = p.esquerdaM;
  if (p.direitaM !== undefined) args.p_direita_m = p.direitaM;
  if (p.faixaM !== undefined) args.p_faixa_m = p.faixaM;
  const { data, error } = await supabase.rpc("superficie_secao_no_km", args);
  if (error) {
    logger.warn({ err: error }, "[cadastro.secaoNoKm]");
    return { ok: false, motivo: motivoDe(error) };
  }
  return {
    ok: true,
    pontos: ((data as LinhaSecao[] | null) ?? []).map((l) => ({
      distanciaEixoM: l.distancia_eixo_m, afastamentoM: l.afastamento_m, cotaM: l.cota_m, norteM: l.norte_m, lesteM: l.leste_m, arquivoId: l.arquivo_id,
    })),
  };
}

/** Um km amostrado no eixo; `cota` nula = nenhuma medida a até o raio. `dtLevantamento` é a do arquivo que deu a cota. */
export interface AmostraPerfil {
  km: number;
  cota: number | null;
  dtLevantamento: string | null;
}

export type ResultadoPerfil = { ok: true; amostras: AmostraPerfil[] } | { ok: false; motivo: MotivoLeitura };

interface LinhaPerfil {
  km: number | string;
  cota_m: number | string | null;
  norte_m: number | string | null;
  leste_m: number | string | null;
  dt_levantamento: string | null;
}

export interface ParamsPerfil {
  superficieId: string;
  eixoId: string;
  /** Km da concessão (o M do eixo). */
  kmIni: number;
  kmFim: number;
}

/** Amostras da superfície ao longo do eixo (uma por km, a cada `PASSO_PERFIL_M` m, raio `RAIO_PERFIL_M` m), em lote. Sem medida no raio: cota nula, nunca interpolada. */
export async function perfilNoEixo(p: ParamsPerfil): Promise<ResultadoPerfil> {
  if (!UUID.test(p.superficieId) || !UUID.test(p.eixoId) || !Number.isFinite(p.kmIni) || !Number.isFinite(p.kmFim)) return RECUSA;
  const supabase = await createServerClient();
  const { data, error } = await supabase.rpc("superficie_perfil_no_eixo", {
    p_superficie: p.superficieId,
    p_eixo: p.eixoId,
    p_km_ini: p.kmIni,
    p_km_fim: p.kmFim,
    p_passo_m: PASSO_PERFIL_M,
    p_raio_m: RAIO_PERFIL_M,
  });
  if (error) {
    logger.warn({ err: error }, "[cadastro.perfilNoEixo]");
    return { ok: false, motivo: motivoDe(error) };
  }
  return {
    ok: true,
    amostras: ((data as LinhaPerfil[] | null) ?? []).map((l) => ({
      km: Number(l.km),
      cota: l.cota_m === null ? null : Number(l.cota_m),
      dtLevantamento: l.dt_levantamento,
    })),
  };
}

export interface SuperficiePrimitiva {
  id: string;
  nome: string;
  versao: number;
  dtLevantamento: string | null;
}

export type ResultadoPrimitiva = { ok: true; superficie: SuperficiePrimitiva | null } | { ok: false };

/**
 * A superfície vigente do terreno primitivo da concessão: tipo `primitivo`, `publicada`, não anulada; a mais recente se houver mais de
 * uma. Lê a tabela pela política de leitura (o administrador também vê as em carga, por isso o filtro de estado é explícito).
 */
export async function superficiePrimitivaVigente(projetoId: string): Promise<ResultadoPrimitiva> {
  const supabase = await createServerClient();
  const { data, error } = await supabase
    .from("superficie")
    .select("id, nome, versao, dt_levantamento, publicada_em")
    .eq("projeto_id", projetoId)
    .eq("tipo", "primitivo")
    .eq("estado", "publicada")
    .is("anulada_em", null)
    .order("publicada_em", { ascending: false })
    .order("versao", { ascending: false })
    .limit(1);
  if (error || !data) {
    if (error) logger.warn({ err: error }, "[cadastro.superficiePrimitivaVigente]");
    return { ok: false };
  }
  const l = (data as unknown as { id: string; nome: string; versao: number; dt_levantamento: string | null }[])[0];
  return { ok: true, superficie: l ? { id: l.id, nome: l.nome, versao: l.versao, dtLevantamento: l.dt_levantamento } : null };
}

/** `sem_superficie`: nada publicado (terreno antigo, sem aviso). `indisponivel`: há superfície (ou não se pôde ver se há), mas a leitura falhou. `lida`: amostras do banco. */
export type TerrenoLidoDaSuperficie =
  | { estado: "sem_superficie" }
  | { estado: "indisponivel" }
  | { estado: "lida"; superficie: { nome: string; dtLevantamento: string | null }; amostras: { km: number; cota: number | null }[] };

/**
 * O terreno do perfil lido da superfície primitiva publicada da concessão, entre `kmIni` e `kmFim` (km da concessão). Sem superfície
 * publicada: `sem_superficie`. Falha na leitura (da tabela ou da função em lote): `indisponivel`, e a tela avisa. A data do levantamento é
 * a da superfície; sem ela, a data dos arquivos só vale se TODOS os que deram cota têm a mesma data (senão nula: nunca uma data inferida).
 */
export async function terrenoDaSuperficie(projetoId: string, eixoId: string, kmIni: number, kmFim: number): Promise<TerrenoLidoDaSuperficie> {
  const sup = await superficiePrimitivaVigente(projetoId);
  if (!sup.ok) return { estado: "indisponivel" };
  if (!sup.superficie) return { estado: "sem_superficie" };
  const r = await perfilNoEixo({ superficieId: sup.superficie.id, eixoId, kmIni, kmFim });
  if (!r.ok) return { estado: "indisponivel" };
  const datas = new Set(r.amostras.filter((a) => a.cota !== null).map((a) => a.dtLevantamento));
  const dataUnica = datas.size === 1 ? [...datas][0] : null;
  return {
    estado: "lida",
    superficie: { nome: sup.superficie.nome, dtLevantamento: sup.superficie.dtLevantamento ?? dataUnica },
    amostras: r.amostras.map((a) => ({ km: a.km, cota: a.cota })),
  };
}
