"use server";

import { revalidatePath } from "next/cache";
import { autorizar, podeAdministrar } from "@/lib/auth";
import { mensagemErroBanco } from "@/lib/db/erro";
import { logger } from "@/lib/logger";
import { createServerClient } from "@/lib/supabase-server";
import { gerarEixosEntrada, type ResultadoGerarEixos } from "./schema";

const NEGADO = "Sem permissão para gerar os eixos desta concessão.";

/**
 * Gera (ou atualiza) o eixo principal de cada rodovia e UF da concessão a partir dos marcos da malha.
 * Quem administra o cliente decide aqui e no banco (`cadastro_gerar_eixos_principais`). Repetir não duplica.
 */
export async function gerarEixosPrincipaisAction(projetoId: string): Promise<ResultadoGerarEixos> {
  const ctx = await autorizar();
  if (!podeAdministrar(ctx)) return { ok: false, error: NEGADO };
  const entrada = gerarEixosEntrada.safeParse({ projetoId });
  if (!entrada.success) return { ok: false, error: "Concessão inválida." };

  const supabase = await createServerClient();
  const { data, error } = await supabase.rpc("cadastro_gerar_eixos_principais", { p_projeto: entrada.data.projetoId });
  if (error) {
    logger.warn({ err: error }, "[cadastro.gerarEixosPrincipais]");
    return {
      ok: false,
      error: mensagemErroBanco(error, {
        rls: NEGADO,
        duplicado: "Dois trechos da malha geram o mesmo código de eixo. Revise os nomes de rodovia dos marcos.",
        funcao_inexistente: "O banco ainda não recebeu a atualização do cadastro rodoviário. Aplique as migrations e tente de novo.",
        padrao: "Não foi possível gerar os eixos. Tente de novo.",
      }),
    };
  }
  const linha = (Array.isArray(data) ? data[0] : data) as { criados?: number; atualizados?: number } | null;
  revalidatePath("/cadastro");
  return { ok: true, criados: linha?.criados ?? 0, atualizados: linha?.atualizados ?? 0 };
}
