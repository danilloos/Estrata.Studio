"use server";

import { revalidatePath } from "next/cache";
import { autorizar, podeAdministrar } from "@/lib/auth";
import { createServerClient } from "@/lib/supabase-server";
import { classificarErroBanco } from "@/lib/db/erro";
import { logger } from "@/lib/logger";
import { NEGADO, type AdminActionState } from "../_shared";
import { descartarArquivoSchema } from "./schema";

/**
 * Actions da tela `/admin/superficies`.
 *
 * Quem pode: `podeAdministrar`, a mesma função que decide se a tela mostra o botão. A regra de verdade
 * (administrador do cliente, arquivo nunca concluído, freio de 15 minutos, justificativa) está no banco,
 * em `superficie_arquivo_descartar` (migrations 0219 e 0220). A chamada vai pelo cliente de dados do
 * usuário logado, nunca pela conexão do dono do banco: a RLS e a conferência da função valem.
 */

const GENERICO = "Não foi possível descartar o arquivo agora. Tente de novo; se persistir, contate o suporte.";

/** Descarta o arquivo com a carga parada. Em recusa por regra (23514), devolve a frase do banco (diz, por exemplo, a partir de quando pode). */
export async function descartarArquivoAction(
  arquivoId: string,
  justificativa: string,
): Promise<AdminActionState & { pontosRemovidos?: number }> {
  const ctx = await autorizar();
  if (!podeAdministrar(ctx)) return NEGADO;

  const parsed = descartarArquivoSchema.safeParse({ arquivoId, justificativa });
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Dados inválidos." };

  const supabase = await createServerClient();
  const { data, error } = await supabase.rpc("superficie_arquivo_descartar", {
    p_arquivo: parsed.data.arquivoId,
    p_justificativa: parsed.data.justificativa,
  });
  if (error) {
    const tipo = classificarErroBanco(error);
    if (tipo === "rls") return { ok: false, error: "Sem permissão para descartar este arquivo." };
    if (tipo === "checagem" && error.message) return { ok: false, error: error.message };
    logger.error({ err: error, arquivoId: parsed.data.arquivoId }, "[admin.superficie.descartarArquivoAction]");
    return { ok: false, error: GENERICO };
  }

  revalidatePath("/admin/superficies");
  const removidos = Number((data as { pontos_removidos?: number | string } | null)?.pontos_removidos ?? 0);
  return { ok: true, pontosRemovidos: Number.isFinite(removidos) ? removidos : 0 };
}
