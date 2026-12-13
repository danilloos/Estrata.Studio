import "server-only";

import { headers } from "next/headers";
import { logger } from "@/lib/logger";
import { estourouLimite } from "@/lib/rate-limit";
import { adminSql } from "@/lib/supabase-admin";

/**
 * Limite de tentativas de login e de "esqueci minha senha" (T-214 C-01/C-03,
 * DECISÃO-30 item 7). O contador vive no Postgres (`registrar_tentativa`,
 * migration 0113) e sobrevive a reinício e deploy do Render — o limite em
 * memória de `lib/rate-limit` zerava a cada subida. Se o banco falhar, cai
 * no limite em memória em vez de liberar tudo.
 *
 * T-273, DECISÃO-107: regra com `soAlarme` (a global) continua contando, mas
 * ao estourar só grava aviso no log — não bloqueia, para um visitante não
 * travar o login de todos os clientes. Quem bloqueia: e-mail e IP.
 */

export interface RegraTentativa {
  chave: string;
  limite: number;
  janelaS: number;
  soAlarme?: boolean;
  /** IP da regra por IP; só nela. Vai ao log quando a regra bloqueia (T-273, DECISÃO-108). */
  ip?: string;
}

const IP_DESCONHECIDO = "desconhecido";

/**
 * IP do cliente. O Render fica atrás do Cloudflare, que grava
 * `CF-Connecting-IP` por cima do que o cliente manda. Sem ele, o último salto
 * do `X-Forwarded-For` (o primeiro o próprio cliente pode forjar).
 */
export async function ipDoCliente(): Promise<string> {
  const h = await headers();
  const cf = h.get("cf-connecting-ip")?.trim();
  if (cf) return cf;
  const saltos = (h.get("x-forwarded-for") ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  return saltos.at(-1) ?? IP_DESCONHECIDO;
}

/** Conta 1 tentativa em cada regra; `true` se alguma regra que bloqueia passou do limite. */
export async function tentativaBloqueada(regras: readonly RegraTentativa[]): Promise<boolean> {
  try {
    const sql = adminSql();
    let bloqueada = false;
    for (const r of regras) {
      const [linha] = await sql`select public.registrar_tentativa(${r.chave}, ${r.limite}, ${r.janelaS}) as estourou`;
      if (linha?.estourou) {
        if (r.soAlarme) alarmar(r);
        else {
          bloqueada = true;
          logarIp(r);
        }
      }
    }
    return bloqueada;
  } catch (err) {
    logger.warn({ err }, "[auth] tentativaBloqueada: banco indisponível, usando limite em memória");
    let bloqueada = false;
    for (const r of regras) {
      if (!estourouLimite(r.chave, r.limite, r.janelaS * 1000)) continue;
      if (r.soAlarme) alarmar(r);
      else {
        bloqueada = true;
        logarIp(r);
      }
    }
    return bloqueada;
  }
}

function alarmar(r: RegraTentativa): void {
  logger.warn({ chave: r.chave, limite: r.limite }, "[auth] tentativaBloqueada: limite global estourado (só alarme, não bloqueia)");
}

// T-273, DECISÃO-108: o IP é dado pessoal; só vai ao log quando o limite por IP bloqueia
// (mede qual IP o app enxerga atrás dos dois Cloudflare). Nunca e-mail.
function logarIp(r: RegraTentativa): void {
  if (!r.ip) return;
  logger.warn({ ip: r.ip, limite: r.limite, janelaS: r.janelaS }, "[auth] tentativaBloqueada: limite por IP bloqueou");
}
