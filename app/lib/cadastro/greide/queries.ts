import "server-only";
import { createServerClient } from "@/lib/supabase-server";
import { logger } from "@/lib/logger";
import { CENARIOS_GREIDE } from "@/lib/cadastro/status";
import {
  coberturaPorTrecho,
  montarIntervalo,
  type DadosIntervalo,
  type EntradaTrecho,
  type MarcoPerfil,
} from "@/lib/domain/cadastro/perfil_intervalo";
import type { MarcoSnv } from "@/lib/domain/cadastro/km";
import { mesclarTerrenoComSuperficie } from "@/lib/domain/cadastro/perfil_superficie";
import { terrenoDaSuperficie } from "@/lib/cadastro/superficie/queries";
import type { DadosTrecho, FonteTerreno, MarcoFora, ObraDoTrecho, PivLinha, PontoGreide, PontoTerreno, TrechoSnv } from "./schema";

interface LinhaTerreno {
  km: number;
  cota_m: number;
  desatualizado?: boolean | null;
  datum_vertical?: string | null;
}
const pontoDoTerreno = (p: LinhaTerreno): PontoTerreno => ({ km: p.km, cota: p.cota_m });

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
 * Um trecho SNV do eixo: o terreno levantado (`eixo_perfil`, fontes `malha_cota` e `topografia`; da topografia ficam fora as
 * linhas `desatualizado`, que só são contadas) e os pontos vigentes do greide
 * (`eixo_greide_piv`, sem `vig_fim`) de cada cenário. Nunca lê a rodovia inteira.
 */
export async function carregarDadosTrecho(eixoId: string, trecho: string): Promise<LeituraTrecho> {
  const supabase = await createServerClient();
  const lerTerreno = (fonte: FonteTerreno) =>
    supabase
      .from("eixo_perfil")
      .select("km, cota_m, desatualizado, datum_vertical")
      .eq("eixo_id", eixoId)
      .eq("trecho_snv", trecho)
      .eq("fonte", fonte)
      .order("km");
  const [terreno, topo, greide, fora, obrasDb] = await Promise.all([
    lerTerreno("malha_cota"),
    lerTerreno("topografia"),
    supabase
      .from("eixo_greide_piv")
      .select("cenario, km_piv, cota_piv, comp_curva_m, rampa_entrada_pct, rampa_saida_pct, km_pcv, km_ptv, tipo_curva, valor_k")
      .eq("eixo_id", eixoId)
      .eq("trecho_snv", trecho)
      .is("vig_fim", null)
      .order("km_piv"),
    supabase.rpc("cadastro_perfil_marcos_fora", { p_eixo: eixoId }),
    supabase.rpc("cadastro_perfil_obras", { p_eixo: eixoId, p_trecho: trecho }),
  ]);
  // Só um aviso, como os marcos de fora: se a leitura das obras falhar, o trecho abre sem barras.
  if (obrasDb.error) logger.warn({ err: obrasDb.error }, "[cadastro.obras]");
  const obras: ObraDoTrecho[] = obrasDb.error
    ? []
    : ((obrasDb.data ?? []) as unknown as { nome: string | null; tipo: string; km_snv_ini: number | string; km_snv_fim: number | string; extensao_m?: number | string | null }[]).map((o) => ({
        kmInicial: Number(o.km_snv_ini),
        kmFinal: Number(o.km_snv_fim),
        nome: o.nome ?? "",
        tipo: o.tipo,
        extensaoM: o.extensao_m == null ? null : Number(o.extensao_m),
      }));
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
  // Só um aviso, como os marcos de fora: se a topografia não puder ser lida, o trecho abre só com os marcos.
  if (topo.error) logger.warn({ err: topo.error }, "[cadastro.topografia]");
  const linhasTopo = topo.error ? [] : ((topo.data ?? []) as unknown as LinhaTerreno[]);
  const porCenario = Object.fromEntries(CENARIOS_GREIDE.map((c) => [c, [] as PontoGreide[]])) as DadosTrecho["greide"];
  for (const l of greide.data as unknown as (Omit<PontoGreide, "km" | "cota"> & { cenario: keyof typeof porCenario; km_piv: number; cota_piv: number })[]) {
    const { cenario, km_piv, cota_piv, ...resto } = l;
    porCenario[cenario]?.push({ km: km_piv, cota: cota_piv, ...resto });
  }
  return {
    ok: true,
    dados: {
      trecho,
      terreno: (terreno.data as unknown as LinhaTerreno[]).map(pontoDoTerreno),
      greide: porCenario,
      marcosFora,
      topografia: linhasTopo.filter((p) => !p.desatualizado).map(pontoDoTerreno),
      datumsTopografia: [
        ...new Set(linhasTopo.filter((p) => !p.desatualizado).map((p) => (p.datum_vertical ?? "").trim()).filter((d) => d !== "")),
      ],
      topografiaDesatualizados: linhasTopo.filter((p) => p.desatualizado).length,
      obras,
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

const PAGINA_MARCOS = 1000;

export type ListaMarcos = { ok: true; marcos: MarcoPerfil[] } | { ok: false };

/**
 * Marcos da rodovia e UF do eixo (km da concessão, km SNV, trecho SNV, zona e trecho homogêneo), em páginas de 1.000. Só
 * essas colunas: o resto dos atributos não sai do banco. A RLS decide o que o usuário vê.
 */
export async function listarMarcosDoEixo(projetoId: string, rodovia: string, uf: string): Promise<ListaMarcos> {
  const supabase = await createServerClient();
  const marcos: MarcoPerfil[] = [];
  for (let desde = 0; ; desde += PAGINA_MARCOS) {
    const { data, error } = await supabase
      .from("malha_marco")
      .select("km, km_snv:atributos->km_snv, trecho_snv:atributos->>trecho_snv, zona:atributos->>zona, th:atributos->>th")
      .eq("projeto_id", projetoId)
      .eq("rodovia", rodovia)
      .eq("uf", uf)
      .order("km")
      .range(desde, desde + PAGINA_MARCOS - 1);
    if (error || !data) {
      if (error) logger.warn({ err: error }, "[cadastro.listarMarcosDoEixo]");
      return { ok: false };
    }
    const texto = (v: string | null) => (v?.trim() ? v.trim() : null);
    for (const l of data as unknown as { km: number | string; km_snv: unknown; trecho_snv: string | null; zona: string | null; th: string | null }[]) {
      const snv = typeof l.km_snv === "number" ? l.km_snv : null;
      marcos.push({ kmConc: Number(l.km), kmSnv: snv, trechoSnv: texto(l.trecho_snv), zona: texto(l.zona), th: texto(l.th) });
    }
    if (data.length < PAGINA_MARCOS) return { ok: true, marcos };
  }
}

export type LeituraIntervalo = { ok: true; dados: DadosIntervalo } | { ok: false };

/**
 * Perfil de um intervalo de marcos: lê (em paralelo) só os trechos SNV que o intervalo toca, com `carregarDadosTrecho`, e monta
 * os pontos no km do marco (`montarIntervalo`). Falha em qualquer trecho tocado = não abre (um desenho com trecho faltando
 * enganaria).
 */
export async function carregarIntervaloPerfil(
  eixoId: string,
  trechos: TrechoSnv[],
  marcos: readonly MarcoSnv[],
  de: number,
  ate: number,
  projetoId?: string
): Promise<LeituraIntervalo> {
  const cobertura = coberturaPorTrecho(marcos, trechos.map((t) => t.trecho_snv));
  const tocados = trechos.filter((t) => cobertura.some((c) => c.trecho === t.trecho_snv && c.kmConcIni <= ate && c.kmConcFim >= de));
  const leituras = await Promise.all(tocados.map((t) => carregarDadosTrecho(eixoId, t.trecho_snv)));
  const entradas: EntradaTrecho[] = [];
  const datums: string[] = [];
  for (let i = 0; i < tocados.length; i++) {
    const l = leituras[i];
    if (!l.ok) return { ok: false };
    const d = l.dados;
    entradas.push({
      trecho: tocados[i].trecho_snv,
      kmSnvIni: tocados[i].km_snv_ini,
      kmSnvFim: tocados[i].km_snv_fim,
      topografia: d.topografia,
      planejado: d.greide.PLANEJADO,
      obras: d.obras,
      marcosFora: d.marcosFora,
      topografiaDesatualizados: d.topografiaDesatualizados,
    });
    for (const x of d.datumsTopografia ?? []) if (!datums.includes(x)) datums.push(x);
  }
  const dados = montarIntervalo({ marcos, trechos: entradas, de, ate, datums });
  // Com a concessão e uma superfície primitiva publicada, o terreno vem dela (ver `mesclarTerrenoComSuperficie`); senão segue o da malha.
  const lida = projetoId ? await terrenoDaSuperficie(projetoId, eixoId, de, ate) : null;
  if (!lida || lida.estado === "sem_superficie") return { ok: true, dados };
  // Há superfície publicada mas a leitura falhou: segue o terreno antigo e a tela avisa.
  if (lida.estado === "indisponivel") return { ok: true, dados: { ...dados, superficieAviso: "indisponivel" } };
  const { terreno, terrenoSuperficie } = mesclarTerrenoComSuperficie({ terreno: dados.terreno, amostras: lida.amostras, superficie: lida.superficie });
  // Leitura boa sem nenhuma cota no intervalo: segue o terreno antigo (onde a superfície não tem nada, vale o antigo) e a tela diz isso.
  return { ok: true, dados: terrenoSuperficie ? { ...dados, terreno, terrenoSuperficie } : { ...dados, superficieAviso: "nao_cobre" } };
}
