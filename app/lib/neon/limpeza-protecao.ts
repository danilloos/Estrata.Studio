import "server-only";

import { logger } from "@/lib/logger";
import { adminSql } from "@/lib/supabase-admin";

/**
 * Limpeza DIÁRIA dos registros vencidos da proteção de acesso (migration 0192): `limite_tentativa` e as quatro tabelas
 * `espera_login*`. Sem serviço novo e sem agendador do banco: o próprio aplicativo pergunta ao banco ao subir e depois a
 * cada hora, enquanto estiver de pé (`instrumentation.ts`).
 *
 * Quem garante "no máximo uma vez por dia, no total" é o BANCO: `limpar_protecao_acesso()` só limpa se a última limpeza
 * foi há 23 horas ou mais (linha `limpeza_controle`, com bloqueio de linha: duas instâncias ao mesmo tempo, só uma
 * limpa) e devolve `null` quando não era a hora. Por isso a pergunta de hora em hora é barata (um UPDATE que não casa
 * nenhuma linha). Aqui se evita nem perguntar: depois de uma limpeza feita por este processo, ele só volta a perguntar
 * depois de 23 horas.
 *
 * Nunca lança nem derruba quem o disparou. Registra só contagens de linhas apagadas, nunca chave, e-mail ou IP.
 */

export type ContagensLimpeza = Record<string, number>;

const INTERVALO_VERIFICACAO_MS = 60 * 60 * 1000;
const SILENCIO_APOS_LIMPAR_MS = 23 * 60 * 60 * 1000;

let proximaPergunta = 0;
let temporizador: ReturnType<typeof setInterval> | null = null;

/** Só no servidor de verdade (nunca no `next build`) e com o endereço do banco configurado. */
export function deveRodarLimpeza(env: Readonly<Record<string, string | undefined>>): boolean {
  return env.NEXT_PHASE !== "phase-production-build" && Boolean(env.DATABASE_URL_ADMIN || env.NEON_DATABASE_URL);
}

/** Pergunta ao banco se é hora de limpar e, se for, limpa tudo o que venceu. Devolve as contagens ou null. */
export async function limparProtecaoDeAcesso(): Promise<ContagensLimpeza | null> {
  if (Date.now() < proximaPergunta) return null;
  try {
    const [linha] = await adminSql()`select public.limpar_protecao_acesso() as r`;
    const r = (linha as { r?: unknown } | undefined)?.r;
    if (r && typeof r === "object") {
      proximaPergunta = Date.now() + SILENCIO_APOS_LIMPAR_MS;
      logger.info(r, "[auth] limpeza diária da proteção de acesso: linhas apagadas por tabela");
      return r as ContagensLimpeza;
    }
    return null;
  } catch (err) {
    logger.warn({ err }, "[auth] limpeza diária da proteção de acesso não rodou; tenta de novo na próxima hora");
    return null;
  }
}

/** Chamado no arranque: dispara agora e a cada hora. Chamar de novo não cria outro temporizador. */
export function iniciarLimpezaDiaria(): void {
  if (temporizador) return;
  void limparProtecaoDeAcesso();
  temporizador = setInterval(() => void limparProtecaoDeAcesso(), INTERVALO_VERIFICACAO_MS);
  // Não segura o processo aberto (o servidor continua de pé por outros motivos; teste e script terminam normalmente).
  (temporizador as { unref?: () => void }).unref?.();
}

/** Só para testes: esquece o temporizador e a memória do processo. */
export function reiniciarLimpezaParaTeste(): void {
  if (temporizador) clearInterval(temporizador);
  temporizador = null;
  proximaPergunta = 0;
}
