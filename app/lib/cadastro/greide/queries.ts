import "server-only";
import { createServerClient } from "@/lib/supabase-server";
import { logger } from "@/lib/logger";
import { CENARIOS } from "@/lib/cadastro/status";
import type { DadosTrecho, MarcoFora, PivLinha, PontoGreide, PontoTerreno, TrechoSnv } from "./schema";

export type ListaTrechos = { ok: true; trechos: TrechoSnv[] } | { ok: false };

/** Trechos SNV do eixo, na ordem do eixo. A RLS decide o que o usuário vê. */
export async function listarTrechosDoEixo(eixoId: string): Promise<ListaTrechos> {
  const supabase = await createServerClient();
  const { data, error } = await supabase
    .from("eixo_snv")
    .select("trecho_snv, km_snv_ini, km_snv_fim")
    .eq("eixo_id", eixoId)
    .order("ordem");
  if (error || !data) {
    if (error) logger.warn({ err: error }, "[cadastro.listarTrechosDoEixo]");
    return { ok: false };
  }
  return { ok: true, trechos: data as unknown as TrechoSnv[] };
}

export type LeituraTrecho = { ok: true; dados: DadosTrecho } | { ok: false };

/**
 * Um trecho SNV do eixo: o terreno levantado (`eixo_perfil`, fonte `malha_cota`) e os pontos vigentes do greide
 * (`eixo_greide_piv`, sem `vig_fim`) de cada cenário. Nunca lê a rodovia inteira.
 */
export async function carregarDadosTrecho(eixoId: string, trecho: string): Promise<LeituraTrecho> {
  const supabase = await createServerClient();
  const [terreno, greide, fora] = await Promise.all([
    supabase
      .from("eixo_perfil")
      .select("km, cota_m")
      .eq("eixo_id", eixoId)
      .eq("trecho_snv", trecho)
      .eq("fonte", "malha_cota")
      .order("km"),
    supabase
      .from("eixo_greide_piv")
      .select("cenario, km_piv, cota_piv, comp_curva_m, rampa_entrada_pct, rampa_saida_pct, km_pcv, km_ptv, tipo_curva, valor_k")
      .eq("eixo_id", eixoId)
      .eq("trecho_snv", trecho)
      .is("vig_fim", null)
      .order("km_piv"),
    supabase.rpc("cadastro_perfil_marcos_fora", { p_eixo: eixoId }),
  ]);
  // Só um aviso: se essa leitura falhar, o trecho abre sem ele.
  if (fora.error) logger.warn({ err: fora.error }, "[cadastro.marcosFora]");
  const marcosFora: MarcoFora[] = fora.error
    ? []
    : ((fora.data ?? []) as unknown as { trecho_snv: string; km_snv: number; km_marco_usado: number; km_marco_fora: number; cota_m_fora: number }[])
        .filter((l) => l.trecho_snv === trecho)
        .map((l) => ({ kmSnv: Number(l.km_snv), kmMarcoUsado: Number(l.km_marco_usado), kmMarcoFora: Number(l.km_marco_fora), cotaFora: Number(l.cota_m_fora) }));
  if (terreno.error || greide.error || !terreno.data || !greide.data) {
    logger.warn({ err: terreno.error ?? greide.error }, "[cadastro.carregarDadosTrecho]");
    return { ok: false };
  }
  const porCenario = Object.fromEntries(CENARIOS.map((c) => [c, [] as PontoGreide[]])) as DadosTrecho["greide"];
  for (const l of greide.data as unknown as (Omit<PontoGreide, "km" | "cota"> & { cenario: keyof typeof porCenario; km_piv: number; cota_piv: number })[]) {
    const { cenario, km_piv, cota_piv, ...resto } = l;
    porCenario[cenario]?.push({ km: km_piv, cota: cota_piv, ...resto });
  }
  return {
    ok: true,
    dados: {
      trecho,
      terreno: (terreno.data as unknown as { km: number; cota_m: number }[]).map(
        (p): PontoTerreno => ({ km: p.km, cota: p.cota_m })
      ),
      greide: porCenario,
      marcosFora,
    },
  };
}

export type ListaPivs = { ok: true; pivs: PivLinha[] } | { ok: false };

/** PIVs do eixo, por trecho SNV e na ordem do km SNV. A RLS decide o que o usuário vê. */
export async function listarPivs(eixoId: string): Promise<ListaPivs> {
  const supabase = await createServerClient();
  const { data, error } = await supabase
    .from("eixo_greide_piv")
    .select(
      "id, trecho_snv, km_piv, cota_piv, rampa_entrada_pct, rampa_saida_pct, comp_curva_m, km_pcv, km_ptv, tipo_curva, valor_k, cenario, vig_ini, vig_fim"
    )
    .eq("eixo_id", eixoId)
    .order("trecho_snv")
    .order("km_piv");
  if (error || !data) {
    if (error) logger.warn({ err: error }, "[cadastro.listarPivs]");
    return { ok: false };
  }
  return { ok: true, pivs: data as unknown as PivLinha[] };
}
