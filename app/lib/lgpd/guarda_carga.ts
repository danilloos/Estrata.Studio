import { z } from "@/lib/zod";

/**
 * Prazo de guarda das cargas (migration 0256): anos, contados da data da carga, até apagar a localização e o contato
 * do motorista. É de cada cliente, sem valor padrão. Os limites espelham o CHECK do banco (paridade no teste).
 */

export const GUARDA_ANOS_MAX = 60;
/** Dias entre definir (ou mudar) o prazo e a primeira anonimização: tempo para corrigir um engano. */
export const ESPERA_DIAS = 7;

const MSG_ANOS = `Informe um número inteiro de 1 a ${GUARDA_ANOS_MAX} anos.`;

/** `anos` nulo retira o prazo. */
export const GuardaCargaSchema = z.object({
  anos: z.number({ error: MSG_ANOS }).int(MSG_ANOS).min(1, MSG_ANOS).max(GUARDA_ANOS_MAX, MSG_ANOS).nullable(),
});

/** Prazo do cliente. `anos` nulo: não definido, nada é anonimizado. */
export type GuardaCarga = { anos: number | null; desde: string | null };

export function comecaEm(desde: string): Date {
  const d = new Date(desde);
  d.setUTCDate(d.getUTCDate() + ESPERA_DIAS);
  return d;
}
