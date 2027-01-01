import "server-only";
import { logger } from "@/lib/logger";
import { createServerClient } from "@/lib/supabase-server";

export type LancamentoAtrasado = { registradoEm: string; paradaEm: string; recebidoEm: string };

/** Marca do lançamento feito antes da parada da obra e recebido depois dela (0263, DECISÃO-527 item 19); sem marca, `null`. */
export async function lancamentoAtrasado(
  tabela: "aplicacao_cbuq" | "ensaio_campo" | "ficha_en_saio" | "saida_carga",
  registroId: string
): Promise<LancamentoAtrasado | null> {
  const supabase = await createServerClient();
  const { data, error } = await supabase
    .from("lancamento_atrasado")
    .select("registrado_em, parada_em, recebido_em")
    .eq("tabela", tabela)
    .eq("registro_id", registroId)
    .maybeSingle();
  if (error) logger.warn({ err: error, tabela }, "[obra.lancamentoAtrasado]");
  if (error || !data) return null;
  return { registradoEm: data.registrado_em as string, paradaEm: data.parada_em as string, recebidoEm: data.recebido_em as string };
}
