import "server-only";
import { logger } from "@/lib/logger";
import { createServerClient } from "@/lib/supabase-server";
import { escaparLike } from "@/lib/domain/format";
import { filtroLotesDaObra } from "../escopo";

/**
 * T-66 — Módulo 4 campo: consulta de lote pelo QR do ticket. Extraído do
 * núcleo na fatia 5 do T-53.
 */

// ----------------------------------------------------------------------------
// T-66 — Módulo 4 campo: consulta de lote por QR do ticket
// ----------------------------------------------------------------------------

export interface LoteQrLookupRow {
  id: string;
  ticket: string;
  data_usinagem: string;
  status: string;
  quantidade_usinada_t: number | null;
  /** Dosagem do lote (via join client-side) p/ contexto no resumo do scan. */
  dosagem: { numero: string; tipo_ligante: string } | null;
}

/**
 * Busca lote pelo nº do ticket do carregamento (QR) na obra ativa.
 * Usado pelo scanner de campo (/campo): scan → resumo → CTA registrar
 * aplicação. Retorna null quando o ticket não existe na obra (RLS filtra
 * cross-obra/tenant).
 */
export async function getLoteByTicket(
  obraId: string,
  ticket: string
): Promise<LoteQrLookupRow | null> {
  const supabase = await createServerClient();
  const t = ticket.trim();
  if (!t) return null;

  const { data, error } = await supabase
    .from("lote_usinagem")
    .select("id, ticket, data_usinagem, status, quantidade_usinada_t, dosagem_id")
    // T-250 fatia 4a: o lote novo da usina ligada à obra (ticket = código do lote) também é achado.
    .or(await filtroLotesDaObra(supabase, obraId))
    .ilike("ticket", escaparLike(t))
    // NB: `lote_usinagem` NÃO tem coluna `excluido_em` (o ciclo de vida do
    // lote é o enum `status`). Filtrar por ela fazia o PostgREST devolver
    // 42703 e a busca por ticket retornar null SEMPRE — bug do T-66 pego no
    // passe visual local (a suite mocka o client e não vê o schema real).
    .maybeSingle();
  if (error) {
    // erro real de infra/schema: precisa aparecer no log (o "não encontrado"
    // legítimo vem como data == null, sem erro).
    logger.warn({ err: error }, "[lote.getLoteByTicket]");
    return null;
  }
  if (!data) return null;

  let dosagem: LoteQrLookupRow["dosagem"] = null;
  if (data.dosagem_id) {
    const { data: d } = await supabase
      .from("projeto_dosagem")
      .select("numero, tipo_ligante")
      .eq("id", data.dosagem_id as string)
      .maybeSingle();
    if (d) {
      dosagem = {
        numero: d.numero as string,
        tipo_ligante: d.tipo_ligante as string,
      };
    }
  }

  return {
    id: data.id as string,
    ticket: data.ticket as string,
    data_usinagem: data.data_usinagem as string,
    status: data.status as string,
    quantidade_usinada_t:
      data.quantidade_usinada_t === null
        ? null
        : Number(data.quantidade_usinada_t),
    dosagem,
  };
}

