import "server-only";

import { logger } from "@/lib/logger";
import { adminSql } from "@/lib/supabase-admin";

/**
 * Espera crescente por e-mail nas tentativas de senha (migration 0188). Sem bloqueio de conta: a espera tem teto
 * de 15 minutos e some sozinha. O contador vive no banco (vale nas duas instalações, sobrevive a reinício) e não
 * consulta a tabela de usuários: e-mail cadastrado e e-mail inexistente têm a mesma espera.
 *
 * Falha do banco libera (a espera é uma camada a mais; os limites por minuto de `tentativas.ts` seguem valendo).
 * O e-mail nunca vai ao log.
 */

function chaveEmail(email: string): string {
  return email.trim().toLowerCase();
}

function segundos(linha: unknown): number {
  const s = Number((linha as { s?: unknown } | undefined)?.s);
  return Number.isFinite(s) && s > 0 ? Math.floor(s) : 0;
}

/** Segundos que faltam para a próxima tentativa deste e-mail valer (0 = livre). Só lê. */
export async function esperaLoginRestanteS(email: string): Promise<number> {
  try {
    const [linha] = await adminSql()`select public.espera_login_restante(${chaveEmail(email)}) as s`;
    return segundos(linha);
  } catch (err) {
    logger.warn({ err }, "[auth] espera de login: banco indisponível ao consultar, seguindo sem espera");
    return 0;
  }
}

/** A senha estava errada: soma uma falha seguida e devolve a nova espera em segundos (0 nas três primeiras). */
export async function registrarFalhaDeSenha(email: string): Promise<number> {
  try {
    const [linha] = await adminSql()`select public.espera_login_falha(${chaveEmail(email)}) as s`;
    return segundos(linha);
  } catch (err) {
    logger.warn({ err }, "[auth] espera de login: banco indisponível ao registrar falha");
    return 0;
  }
}

/** Entrou, ou concluiu troca/redefinição de senha: apaga a espera do e-mail. */
export async function zerarEsperaLogin(email: string): Promise<void> {
  try {
    await adminSql()`select public.espera_login_zerar(${chaveEmail(email)})`;
  } catch (err) {
    logger.warn({ err }, "[auth] espera de login: banco indisponível ao zerar");
  }
}

/** "Tente de novo em N segundos/minutos." Minutos arredondados para cima; nunca o número de tentativas. */
export function fraseDeEspera(segundosDeEspera: number): string {
  const s = Math.max(1, Math.ceil(segundosDeEspera));
  if (s < 60) return `Tente de novo em ${s} ${s === 1 ? "segundo" : "segundos"}.`;
  const min = Math.ceil(s / 60);
  return `Tente de novo em ${min} ${min === 1 ? "minuto" : "minutos"}.`;
}
