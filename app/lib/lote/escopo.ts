import "server-only";
import { logger } from "@/lib/logger";
import { createServerClient } from "@/lib/supabase-server";
import { somarSaidasPorLote, volumePorObra, type LoteComVolume } from "@/lib/domain/carga/volume";

type Supabase = Awaited<ReturnType<typeof createServerClient>>;

/** Massa do lote na obra, em toneladas: o que virou aplicação e o que voltou da pista. */
export type MassaDoLote = { aplicada: number; devolvida: number };

/** Lote sem linha na view tem massa zero; erro de leitura ou falta de obra devolve `null` (a tela mostra traço, não zero). */
export async function massaDosLotes(obraId: string | null, ids: readonly string[]): Promise<Record<string, MassaDoLote> | null> {
  if (!obraId) return null;
  if (ids.length === 0) return {};
  const supabase = await createServerClient();
  const { data, error } = await supabase.from("vw_lote_massa").select("lote_id, aplicada_t, devolvida_t").in("lote_id", ids).eq("obra_id", obraId);
  if (error) {
    logger.warn({ err: error }, "[lote.massaDosLotes]");
    return null;
  }
  const massas: Record<string, MassaDoLote> = Object.fromEntries(ids.map((id) => [id, { aplicada: 0, devolvida: 0 }]));
  for (const m of data ?? []) massas[m.lote_id as string] = { aplicada: Number(m.aplicada_t), devolvida: Number(m.devolvida_t) };
  return massas;
}

/**
 * Escopo "lotes da obra" (T-250 fatia 3, DECISÃO-76): o lote antigo da obra
 * (`obra_id` = obra) MAIS o lote novo (sem obra) das usinas que atendem a obra
 * (`usina_obra`). Devolve a expressão para `.or(...)` do PostgREST. A RLS
 * continua valendo por cima; este filtro só respeita a obra ativa do cookie.
 *
 * Erro ao ler os vínculos nunca amplia o escopo: cai só nos lotes da obra.
 */
export async function filtroLotesDaObra(supabase: Supabase, obraId: string): Promise<string> {
  const soDaObra = `obra_id.eq.${obraId}`;
  const { data, error } = await supabase.from("usina_obra").select("usina_id").eq("obra_id", obraId);
  if (error) {
    logger.warn({ err: error }, "[lote.filtroLotesDaObra]");
    return soDaObra;
  }
  const usinas = [...new Set((data ?? []).map((v) => v.usina_id as string))];
  return usinas.length === 0 ? soDaObra : `${soDaObra},and(obra_id.is.null,usina_id.in.(${usinas.join(",")}))`;
}

/**
 * Volume na obra (T-250 4a-b, DECISÃO-80): o lote da usina (sem obra) conta só as saídas
 * não canceladas com destino = a obra; o lote antigo fica como está. Erro ao ler a soma
 * conta 0 para o lote novo (nunca o lote inteiro).
 */
export async function volumeNaObra<T extends LoteComVolume>(supabase: Supabase, obraId: string, lotes: readonly T[]): Promise<T[]> {
  const novos = lotes.filter((l) => l.obra_id === null).map((l) => l.id);
  if (novos.length === 0) return [...lotes];
  // Soma feita no banco (`vw_saida_volume_obra`, sem as canceladas, RLS de quem consulta):
  // uma linha por lote, sem o corte de 1000 linhas da Data API sobre as saídas.
  const { data, error } = await supabase
    .from("vw_saida_volume_obra")
    .select("lote_id, quantidade_t")
    .in("lote_id", novos)
    .eq("obra_id", obraId);
  if (error) logger.warn({ err: error }, "[lote.volumeNaObra]");
  const somas = (error ? [] : (data ?? [])) as { lote_id: string; quantidade_t: number | string }[];
  return volumePorObra(lotes, somarSaidasPorLote(somas.map((s) => ({ lote_id: s.lote_id, peso_t: s.quantidade_t }))));
}
