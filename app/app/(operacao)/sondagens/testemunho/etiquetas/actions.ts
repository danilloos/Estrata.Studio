"use server";

import { revalidatePath } from "next/cache";
import { requireUser, getActiveObraContext, podeEscreverConcessao, podeAnularCodigoTestemunho, SO_CONSULTA } from "@/lib/auth";
import { fieldErrorsOf } from "@/lib/form/field-errors";
import { ANULACAO_SCHEMA, RESERVA_SCHEMA } from "@/lib/testemunho/schema";
import { anularCodigo, projetoDaReserva, reservarCodigos } from "@/lib/testemunho/queries";

export type ReservaActionState =
  | { ok: true; loteId: string; total: number }
  | { ok: false; error?: string; fieldErrors?: Record<string, string> }
  | null;

export type AnulacaoActionState = { ok: true } | { ok: false; error?: string; fieldErrors?: Record<string, string> } | null;

const ROTA = "/sondagens/testemunho/etiquetas";

/** Reserva até 50 códigos na concessão da obra ativa. Quem escreve na concessão reserva (a mesma função da tela). */
export async function reservarCodigosAction(_prev: ReservaActionState, formData: FormData): Promise<ReservaActionState> {
  await requireUser();
  const parsed = RESERVA_SCHEMA.safeParse({ quantidade: formData.get("quantidade") });
  if (!parsed.success) return { ok: false, error: "Verifique os campos.", fieldErrors: fieldErrorsOf(parsed.error) };

  // A concessão vem do contexto da obra ativa no servidor, nunca do formulário.
  const { projetoId } = await getActiveObraContext();
  if (!projetoId) return { ok: false, error: "Selecione uma obra com concessão para reservar códigos." };
  if (!(await podeEscreverConcessao(projetoId))) return { ok: false, error: SO_CONSULTA };

  const r = await reservarCodigos(projetoId, parsed.data.quantidade);
  if (!r.ok) return { ok: false, error: r.error };
  revalidatePath(ROTA);
  return { ok: true, loteId: r.loteId, total: r.codigos.length };
}

/** Anula um código reservado e não usado. Gestor ou administrador da concessão da própria reserva. */
export async function anularCodigoAction(_prev: AnulacaoActionState, formData: FormData): Promise<AnulacaoActionState> {
  await requireUser();
  const parsed = ANULACAO_SCHEMA.safeParse({ reservaId: formData.get("reservaId"), motivo: formData.get("motivo") });
  if (!parsed.success) return { ok: false, error: "Verifique os campos.", fieldErrors: fieldErrorsOf(parsed.error) };

  const projetoId = await projetoDaReserva(parsed.data.reservaId);
  if (!projetoId) return { ok: false, error: "Código reservado não encontrado." };
  if (!(await podeAnularCodigoTestemunho(projetoId))) {
    return { ok: false, error: "Só o gestor ou o administrador pode anular um código reservado." };
  }

  const r = await anularCodigo(parsed.data.reservaId, parsed.data.motivo);
  if (!r.ok) return { ok: false, error: r.error };
  revalidatePath(ROTA);
  return { ok: true };
}
