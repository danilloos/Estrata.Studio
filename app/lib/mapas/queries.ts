import "server-only";
import { createServerClient } from "@/lib/supabase-server";
import { listEstoqueLigante } from "@/lib/estoque_ligante/queries";
import { listEstoqueRap } from "@/lib/estoque_rap/queries";
import { logger } from "@/lib/logger";
import type {
  MapaObraNc,
  MapaPatioFresagem,
  MapaUsinaEstoque,
  MapaUsinaProducao,
} from "./schema";
import { inicioDoMesLocal } from "@/lib/domain/format";

/** ISO date (yyyy-mm-dd) do 1º dia do mês corrente — janela das camadas de produção/fresagem. */
function inicioDoMesCorrente(): string {
  return inicioDoMesLocal(0);
}

/**
 * Marker de NC (Mapas F6) — 1 ponto por obra, taxa agregada de todas as
 * FEs/meses de `vw_kpi_taxa_nc` (soma de nc_count/avaliados, não média das
 * médias — evita distorcer o peso de meses/FEs com poucas fichas).
 */
export async function getObraNc(obraId: string, verRelatorios = true): Promise<MapaObraNc | null> {
  const supabase = await createServerClient();
  const [{ data: obra, error: obraError }, { data: nc, error: ncError }] = await Promise.all([
    supabase.from("obra").select("id, nome, latitude, longitude").eq("id", obraId).maybeSingle(),
    // Campo: sem acesso a relatórios a taxa nem é consultada; o marcador da obra continua.
    verRelatorios
      ? supabase.from("vw_kpi_taxa_nc").select("nc_count, avaliados").eq("obra_id", obraId)
      : Promise.resolve({ data: null, error: null }),
  ]);

  if (obraError || !obra) {
    if (obraError) logger.warn({ err: obraError }, "[mapas.getObraNc]");
    return null;
  }
  if (ncError) logger.warn({ err: ncError }, "[mapas.getObraNc]");

  const totalAvaliados = (nc ?? []).reduce((acc, r) => acc + Number(r.avaliados ?? 0), 0);
  const totalNc = (nc ?? []).reduce((acc, r) => acc + Number(r.nc_count ?? 0), 0);

  return {
    obraId: obra.id,
    nome: obra.nome,
    latitude: obra.latitude,
    longitude: obra.longitude,
    taxaNcPct: totalAvaliados > 0 ? Math.round((totalNc / totalAvaliados) * 10000) / 100 : null,
    ...(verRelatorios ? {} : { semTaxa: true as const }),
  };
}

/** Marker de produção (Mapas F6) — soma de `lote_usinagem.quantidade_usinada_t` por usina, mês corrente. */
export async function listUsinasProducao(obraId: string): Promise<MapaUsinaProducao[]> {
  const supabase = await createServerClient();
  const [{ data: usinas, error: usinaError }, { data: lotes, error: loteError }] =
    await Promise.all([
      supabase
        .from("usina")
        .select("id, nome, latitude, longitude, usina_obra!inner(obra_id)")
        .eq("usina_obra.obra_id", obraId)
        .not("latitude", "is", null),
      supabase
        .from("lote_usinagem")
        .select("usina_id, quantidade_usinada_t")
        .eq("obra_id", obraId)
        .not("usina_id", "is", null)
        .gte("data_usinagem", inicioDoMesCorrente()),
    ]);

  if (usinaError) logger.warn({ err: usinaError }, "[mapas.listUsinasProducao]");
  if (loteError) logger.warn({ err: loteError }, "[mapas.listUsinasProducao]");
  if (!usinas) return [];

  const producaoPorUsina = new Map<string, number>();
  for (const lote of lotes ?? []) {
    if (!lote.usina_id) continue;
    const atual = producaoPorUsina.get(lote.usina_id) ?? 0;
    producaoPorUsina.set(lote.usina_id, atual + Number(lote.quantidade_usinada_t ?? 0));
  }

  return usinas
    .filter((u): u is typeof u & { latitude: number; longitude: number } =>
      typeof u.latitude === "number" && typeof u.longitude === "number"
    )
    .map((u) => ({
      usinaId: u.id,
      nome: u.nome,
      latitude: u.latitude,
      longitude: u.longitude,
      producaoT: producaoPorUsina.get(u.id) ?? 0,
    }));
}

/**
 * Usinas com saldo de estoque (Mapas F6 + dashboard `/usinas`) — soma do saldo
 * de ligante entre ligantes e do RAP (m³), por usina. Latitude/longitude podem
 * ser null (usina sem georef não entra no mapa, mas entra na listagem).
 */
export async function listUsinasEstoque(obraId: string): Promise<MapaUsinaEstoque[]> {
  const [supabase, saldosLigante, saldosRap] = await Promise.all([
    createServerClient(),
    listEstoqueLigante(obraId),
    listEstoqueRap(obraId),
  ]);

  const { data: usinas, error } = await supabase
    .from("usina")
    .select("id, nome, latitude, longitude, usina_obra!inner(obra_id)")
    .eq("usina_obra.obra_id", obraId);

  if (error) logger.warn({ err: error }, "[mapas.listUsinasEstoque]");
  if (!usinas) return [];

  const saldoLigantePorUsina = new Map<string, number>();
  for (const s of saldosLigante) {
    saldoLigantePorUsina.set(
      s.usina_id,
      (saldoLigantePorUsina.get(s.usina_id) ?? 0) + s.saldo_t
    );
  }
  const saldoRapPorUsina = new Map<string, number>();
  for (const s of saldosRap) {
    saldoRapPorUsina.set(
      s.usina_id,
      (saldoRapPorUsina.get(s.usina_id) ?? 0) + s.saldo_m3
    );
  }

  return usinas.map((u) => ({
    usinaId: u.id,
    nome: u.nome,
    latitude: u.latitude,
    longitude: u.longitude,
    saldoLiganteT: saldoLigantePorUsina.get(u.id) ?? 0,
    saldoRapM3: saldoRapPorUsina.get(u.id) ?? 0,
  }));
}

/** Marker de fresagem (Mapas F6) — soma de `fresagem_registro.volume_m3` por pilha, mês corrente. */
export async function listPatiosFresagemVolume(obraId: string): Promise<MapaPatioFresagem[]> {
  const supabase = await createServerClient();
  const [{ data: patios, error: patioError }, { data: registros, error: regError }] =
    await Promise.all([
      supabase
        .from("estoque_pilha")
        .select("id, nome, latitude, longitude")
        .eq("obra_id", obraId)
        .eq("ativo", true)
        .not("latitude", "is", null),
      supabase
        .from("fresagem_registro")
        .select("patio_id, volume_m3")
        .eq("obra_id", obraId)
        .is("excluido_em", null)
        .gte("data", inicioDoMesCorrente()),
    ]);

  if (patioError) logger.warn({ err: patioError }, "[mapas.listPatiosFresagemVolume]");
  if (regError) logger.warn({ err: regError }, "[mapas.listPatiosFresagemVolume]");
  if (!patios) return [];

  const volumePorPatio = new Map<string, number>();
  for (const r of registros ?? []) {
    const atual = volumePorPatio.get(r.patio_id) ?? 0;
    volumePorPatio.set(r.patio_id, atual + Number(r.volume_m3 ?? 0));
  }

  return patios
    .filter((p): p is typeof p & { latitude: number; longitude: number } =>
      typeof p.latitude === "number" && typeof p.longitude === "number"
    )
    .map((p) => ({
      patioId: p.id,
      nome: p.nome,
      latitude: p.latitude,
      longitude: p.longitude,
      volumeM3: volumePorPatio.get(p.id) ?? 0,
    }));
}
