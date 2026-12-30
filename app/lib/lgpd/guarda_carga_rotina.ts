import "server-only";

import { logger } from "@/lib/logger";
import { adminSql } from "@/lib/supabase-admin";

/**
 * Prazo de guarda das cargas (migration 0256): o aplicativo pergunta ao banco ao subir e a cada hora
 * (`instrumentation.ts`). O banco decide se é hora (uma volta a cada 23 h, somando todas as instâncias) e o que venceu.
 * Lote cheio: a pergunta da hora seguinte continua, por isso este processo não guarda memória da última volta.
 *
 * Nunca lança. Registra só contagens.
 */
const INTERVALO_MS = 60 * 60 * 1000;

let temporizador: ReturnType<typeof setInterval> | null = null;

export async function anonimizarCargasVencidas(): Promise<void> {
  try {
    const [linha] = await adminSql()`select public.anonimizar_cargas_vencidas() as r`;
    const r = (linha as { r?: Record<string, number> | null } | undefined)?.r;
    if (r) logger.info(r, "[lgpd] prazo de guarda das cargas: linhas tratadas");
  } catch (err) {
    logger.warn({ err }, "[lgpd] prazo de guarda das cargas não rodou; tenta de novo na próxima hora");
  }
}

/** Chamado no arranque: dispara agora e a cada hora. Chamar de novo não cria outro temporizador. */
export function iniciarGuardaCarga(): void {
  if (temporizador) return;
  void anonimizarCargasVencidas();
  temporizador = setInterval(() => void anonimizarCargasVencidas(), INTERVALO_MS);
  // Não segura o processo aberto.
  (temporizador as { unref?: () => void }).unref?.();
}

/** Só para testes. */
export function pararGuardaCargaParaTeste(): void {
  if (temporizador) clearInterval(temporizador);
  temporizador = null;
}
