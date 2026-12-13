import "server-only";
import { createAdminClient } from "@/lib/supabase-admin";
import { logger } from "@/lib/logger";

/** Aviso mostrado quando a hierarquia não pôde ser atualizada depois de uma importação. */
export const AVISO_HIERARQUIA =
  'A importação foi gravada, mas não foi possível atualizar os trechos homogêneos agora. Use "Recalcular a partir da malha" em Trechos homogêneos.';

export type ResultadoHierarquia =
  | { ok: true; trechos: number; acessos: number }
  | { ok: false; aviso: string };

/**
 * T-281 — depois de uma importação que muda a malha ou as obras, atualiza os
 * trechos homogêneos e o vínculo dos acessos (`obra_hierarquia_recalcular`,
 * só o dono do banco executa). A importação já foi gravada: falha aqui não
 * lança — loga e devolve um aviso para quem chamou mostrar.
 */
export async function atualizarHierarquia(projetoId: string): Promise<ResultadoHierarquia> {
  try {
    const { data, error } = await createAdminClient().rpc("obra_hierarquia_recalcular", { p_projeto: projetoId });
    if (error) {
      logger.warn({ err: error, projetoId }, "[malha.atualizarHierarquia]");
      return { ok: false, aviso: AVISO_HIERARQUIA };
    }
    const r = (data ?? {}) as { trechos_homogeneos?: number; acessos_vinculados?: number };
    return { ok: true, trechos: Number(r.trechos_homogeneos) || 0, acessos: Number(r.acessos_vinculados) || 0 };
  } catch (err) {
    logger.warn({ err, projetoId }, "[malha.atualizarHierarquia]");
    return { ok: false, aviso: AVISO_HIERARQUIA };
  }
}

/**
 * T-208 — depois de uma importação que muda a malha, regera o nome das obras
 * `nome_automatico` da concessão. A importação já foi gravada: falha aqui só
 * loga e devolve 0 (o botão "Recalcular nomes das obras" refaz depois).
 * T-281 — em seguida atualiza a hierarquia (`atualizarHierarquia`); o aviso de
 * falha desta parte vem em `renomearEAtualizarHierarquia`.
 */
export async function renomearObrasAutomaticas(projetoId: string): Promise<number> {
  return (await renomearEAtualizarHierarquia(projetoId)).renomeadas;
}

export async function renomearEAtualizarHierarquia(
  projetoId: string
): Promise<{ renomeadas: number; aviso?: string }> {
  const { data, error } = await createAdminClient().rpc("obra_renomear_automaticas", {
    p_projeto: projetoId,
  });
  let renomeadas = 0;
  if (error) {
    logger.warn({ err: error, projetoId }, "[malha.renomearObrasAutomaticas]");
  } else {
    renomeadas = Number(data) || 0;
  }
  const hierarquia = await atualizarHierarquia(projetoId);
  return hierarquia.ok ? { renomeadas } : { renomeadas, aviso: hierarquia.aviso };
}
