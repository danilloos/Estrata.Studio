import "server-only";
import { createServerClient } from "@/lib/supabase-server";
import { logger } from "@/lib/logger";
import { lerPaginado } from "@/lib/db/paginar";
import { formatDecimal } from "@/lib/domain/format";
import { normalizeListRow } from "@/lib/ensaio/queries";
import type { EnsaioListRow } from "@/lib/ensaio/schema";

/**
 * Ponte ensaio↔camada de sondagem (SPECS §Sondagens §3.7, T-193). Espelha o T-127
 * (jazida): o ensaio aponta para a camada por `ref_tipo='sondagem_camada'` +
 * `ref_id`, sem trigger — CBR/LL/LP/granulometria do boletim são ensaios comuns,
 * não colunas novas. Leitura pelo client RLS (o ensaio é visível por obra).
 */

const MAX_PAGINAS = 100;
/** UUIDs por `.in()`: a lista vai na URL do Data API. */
const LOTE_IN = 80;

const SELECT_ENSAIO =
  "id, data, familia, etapa, ref_tipo, ref_id, ref_label, tipo, norma, resultado, parecer, responsavel, laboratorio, criado_em";

function emLotes<T>(xs: T[]): T[][] {
  return Array.from({ length: Math.ceil(xs.length / LOTE_IN) }, (_, i) => xs.slice(i * LOTE_IN, (i + 1) * LOTE_IN));
}

/**
 * Ensaios ligados às camadas, agrupados por `ref_id`. Lotes de ids, cada um
 * paginado até a página vazia (o Data API limita as linhas por requisição); erro ou
 * teto de páginas num lote marca `falhou` e o lote não entra (a tela avisa).
 */
export async function listEnsaiosPorCamadas(
  camadaIds: string[]
): Promise<{ porCamada: Map<string, EnsaioListRow[]>; falhou: boolean }> {
  const porCamada = new Map<string, EnsaioListRow[]>();
  let falhou = false;
  if (camadaIds.length === 0) return { porCamada, falhou };
  const supabase = await createServerClient();

  for (const lote of emLotes([...new Set(camadaIds)])) {
    const r = await lerPaginado(
      () => supabase.from("ensaio").select(SELECT_ENSAIO).eq("ref_tipo", "sondagem_camada").in("ref_id", lote),
      [["data", "desc"], "id"],
      { maxPaginas: MAX_PAGINAS }
    );
    if (!r.ok) {
      logger.warn({ err: r.error }, "[sondagem.listEnsaiosPorCamadas]");
      falhou = true;
      continue;
    }
    const linhas = r.rows;
    for (const l of linhas) {
      const row = normalizeListRow(l);
      if (!row.ref_id) continue;
      porCamada.set(row.ref_id, [...(porCamada.get(row.ref_id) ?? []), row]);
    }
  }
  return { porCamada, falhou };
}

/** "SP-001 · 1,00–2,45 m · Areia fina siltosa" (descrição truncada em 40 caracteres). */
export function rotuloCamada(c: {
  codigo: string;
  prof_de_m: number;
  prof_ate_m: number;
  descricao?: string | null;
}): string {
  const faixa = `${formatDecimal(c.prof_de_m, 2)}–${formatDecimal(c.prof_ate_m, 2)} m`;
  const d = (c.descricao ?? "").trim();
  const curta = d.length > 40 ? `${d.slice(0, 39).trimEnd()}…` : d;
  return [c.codigo, faixa, curta].filter(Boolean).join(" · ");
}

/** Deep-link do "Registrar ensaio" — mesma forma do T-127 (`PontosColetaPanel`). */
export function hrefRegistrarEnsaioCamada(camadaId: string, rotulo: string): string {
  return `/ensaios?action=addEnsaio&ref_tipo=sondagem_camada&ref_id=${camadaId}&ref_label=${encodeURIComponent(rotulo)}`;
}

/**
 * Resolve `ref_id` de um ensaio para a camada: rótulo legível + link do furo. `null`
 * se a camada não existe ou o RLS a esconde (ref órfã/de outra concessão).
 */
export async function resolverRefCamada(
  camadaId: string
): Promise<{ rotulo: string; href: string; sondagemId: string } | null> {
  const supabase = await createServerClient();
  const { data: c, error } = await supabase
    .from("sondagem_camada")
    .select("id, sondagem_id, prof_de_m, prof_ate_m, descricao")
    .eq("id", camadaId)
    .maybeSingle();
  if (error || !c) {
    if (error) logger.warn({ err: error }, "[sondagem.resolverRefCamada]");
    return null;
  }
  const { data: s } = await supabase
    .from("sondagem")
    .select("codigo")
    .eq("id", c.sondagem_id as string)
    .is("excluido_em", null)
    .maybeSingle();
  if (!s) return null;
  return {
    rotulo: rotuloCamada({
      codigo: s.codigo as string,
      prof_de_m: Number(c.prof_de_m),
      prof_ate_m: Number(c.prof_ate_m),
      descricao: c.descricao as string | null,
    }),
    href: `/sondagens/${c.sondagem_id}`,
    sondagemId: c.sondagem_id as string,
  };
}
