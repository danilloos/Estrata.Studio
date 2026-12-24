import "server-only";
import { createServerClient } from "@/lib/supabase-server";
import { logger } from "@/lib/logger";
import { classificarErroBanco } from "@/lib/db/erro";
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
