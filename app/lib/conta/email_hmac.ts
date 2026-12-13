import "server-only";

import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * Identificador do e-mail de uma conta cancelada — SPECS-Pavicycle.studio.md
 * §Conta-Cancelamento §3: HMAC-SHA256(CONTA_EMAIL_PEPPER, lower(trim(email))),
 * em hex. É o único rastro do e-mail que sobrevive ao cancelamento.
 *
 * Sem o pepper devolve `null` — quem chama decide (cancelar e restaurar
 * falham fechados; o convite segue). O pepper, o e-mail e o HMAC nunca vão
 * para log.
 */
export function emailHmac(email: string): string | null {
  const pepper = process.env.CONTA_EMAIL_PEPPER;
  if (!pepper) return null;
  return createHmac("sha256", pepper).update(email.trim().toLowerCase()).digest("hex");
}

/** Compara dois HMACs em tempo constante — o `!==` vazaria, pelo tempo, quantos caracteres batem. */
export function hmacIgual(a: string, b: string): boolean {
  const ba = Buffer.from(a);
  const bb = Buffer.from(b);
  return ba.length === bb.length && timingSafeEqual(ba, bb);
}
