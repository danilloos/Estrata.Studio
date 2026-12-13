"use server";

import { requireUser, requireActiveObra } from "@/lib/auth";
import { getLoteByTicket } from "@/lib/lote/qr/queries";
import { LOTE_FORM_SCHEMA } from "@/lib/lote/schema";

/**
 * Server Action — consulta lote pelo ticket do QR (T-66 /campo).
 * RLS + obra ativa do cookie filtram o acesso; ticket inexistente é
 * resposta normal (não erro).
 */
export async function consultarTicketAction(
  ticket: string
): Promise<
  | {
      ok: true;
      lote: {
        id: string;
        ticket: string;
        data_usinagem: string;
        status: string;
        quantidade_usinada_t: number | null;
        dosagem: { numero: string; tipo_ligante: string } | null;
      } | null;
    }
  | { ok: false; error: string }
> {
  await requireUser();
  const obraId = await requireActiveObra();
  // T-224 F4: o argumento vem do cliente — mesma regra do ticket do cadastro.
  const parsed = LOTE_FORM_SCHEMA.shape.ticket.safeParse(ticket);
  if (!parsed.success) return { ok: false, error: "Informe o número do ticket (até 50 caracteres)." };

  const lote = await getLoteByTicket(obraId, parsed.data);
  return { ok: true, lote };
}
