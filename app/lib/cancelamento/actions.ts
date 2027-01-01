"use server";

import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth";
import { mensagemErroBanco } from "@/lib/db/erro";
import { logger } from "@/lib/logger";
import { createServerClient } from "@/lib/supabase-server";
import { CANCELAR_REGISTRO_SCHEMA, type TabelaCancelavel } from "./schema";

const ROTAS: Record<TabelaCancelavel, string[]> = {
  fresagem_registro: ["/fresagem", "/rap", "/usinas"],
  transferencia_rap: ["/rap", "/usinas"],
  estoque_pilha: ["/rap"],
  jazida: ["/jazidas"],
  densidade_obra: ["/densidades", "/fresagem", "/rap", "/usinas"],
};

/** Cancela com motivo; nunca apaga. Quem pode é decidido no banco (`cancelar_registro`), a mesma regra de `quemCancela`. */
export async function cancelarRegistroAction(tabela: TabelaCancelavel, id: string, motivo: string): Promise<{ ok: boolean; error?: string }> {
  await requireUser();
  const parsed = CANCELAR_REGISTRO_SCHEMA.safeParse({ tabela, id, motivo });
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message };

  const supabase = await createServerClient();
  const { error } = await supabase.rpc("cancelar_registro", {
    p_tabela: parsed.data.tabela,
    p_id: parsed.data.id,
    p_motivo: parsed.data.motivo,
  });
  if (error) {
    logger.warn({ err: error }, "[cancelamento.cancelarRegistroAction]");
    return {
      ok: false,
      error: mensagemErroBanco(error, {
        rls: "Só o administrador do cliente, o gestor da obra ou quem fez o lançamento pode cancelar.",
        duplicado: "Este registro já foi cancelado. Atualize a página.",
        checagem: "Esta pilha tem fresagem, transferência ou lote ligado a ela. Cancele ou corrija esses registros antes.",
        padrao: "Não foi possível cancelar. Atualize a página e tente de novo.",
      }),
    };
  }
  for (const rota of ROTAS[parsed.data.tabela]) revalidatePath(rota, "layout");
  return { ok: true };
}
