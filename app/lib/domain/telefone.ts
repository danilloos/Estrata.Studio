/**
 * Telefone do Brasil para WhatsApp (T-250, DECISÃO-79). Puro.
 * Guarda em E.164 sem "+": 55 + DDD (sem zero) + celular 9xxxxxxxx ou fixo [2-5]xxxxxxx.
 * Espelha `normalizar_whatsapp` (migration 0138; paridade em saida_paridade_sql.test.ts e C396).
 */
export const WHATSAPP_E164_REGEX = /^55[1-9]{2}(9[0-9]{8}|[2-5][0-9]{7})$/;

export const WHATSAPP_MENSAGEM = "WhatsApp inválido: informe DDD + número (ex.: (71) 99999-8888).";

export function normalizarWhatsapp(texto: string): string | null {
  const d = texto.replace(/\D/g, "").replace(/^0+/, "");
  if (WHATSAPP_E164_REGEX.test(d)) return d;
  if (WHATSAPP_E164_REGEX.test(`55${d}`)) return `55${d}`;
  return null;
}

/** "5571999998888" → "(71) 99999-8888"; fora do padrão volta como veio. */
export function formatarTelefone(e164: string): string {
  if (!WHATSAPP_E164_REGEX.test(e164)) return e164;
  const ddd = e164.slice(2, 4);
  const n = e164.slice(4);
  return `(${ddd}) ${n.slice(0, n.length - 4)}-${n.slice(-4)}`;
}

/** Link que abre o WhatsApp do próprio celular com o número e a mensagem (sem API). */
export function linkWhatsapp(e164: string, texto: string): string {
  return `https://wa.me/${e164}?text=${encodeURIComponent(texto)}`;
}
