"use server";

import { revalidatePath } from "next/cache";
import { autorizar, podeAdministrar } from "@/lib/auth";
import { mensagemErroBanco } from "@/lib/db/erro";
import { logger } from "@/lib/logger";
import { createServerClient } from "@/lib/supabase-server";
import { carregarPerfilEntrada, type ResultadoCarregarPerfil } from "./schema";

const NEGADO = "Sem permissão para carregar o perfil deste eixo.";

/**
 * Carrega (ou recarrega) o perfil do eixo principal a partir das cotas dos marcos da malha (`malha_cota`).
 * Quem administra o cliente decide aqui e no banco (`cadastro_carregar_perfil`). Repetir troca os pontos da
 * mesma fonte e tira a marca de desatualizado.
 */
export async function carregarPerfilAction(eixoId: string): Promise<ResultadoCarregarPerfil> {
  const ctx = await autorizar();
  if (!podeAdministrar(ctx)) return { ok: false, error: NEGADO };
  const entrada = carregarPerfilEntrada.safeParse({ eixoId });
  if (!entrada.success) return { ok: false, error: "Eixo inválido." };

  const supabase = await createServerClient();
  const { data, error } = await supabase.rpc("cadastro_carregar_perfil", { p_eixo: entrada.data.eixoId });
  if (error) {
    logger.warn({ err: error }, "[cadastro.carregarPerfil]");
    return {
      ok: false,
      error: mensagemErroBanco(error, {
        rls: NEGADO,
        checagem: "Só o eixo principal (pista simples, ou pista dupla crescente ou decrescente) tem perfil.",
        funcao_inexistente: "O banco ainda não recebeu a atualização do cadastro rodoviário. Aplique as migrations e tente de novo.",
        padrao: "Não foi possível carregar o perfil. Tente de novo.",
      }),
    };
  }
  revalidatePath("/cadastro");
  return { ok: true, pontos: typeof data === "number" ? data : Number(data ?? 0) };
}
