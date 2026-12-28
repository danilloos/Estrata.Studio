"use server";

import { revalidatePath } from "next/cache";
import { getActiveObraContext, podeCancelarRemessa, podeEscreverConcessao, requireUser, SO_CONSULTA } from "@/lib/auth";
import { fieldErrorsFirstOf } from "@/lib/form/field-errors";
import { cancelarEnvio, despacharEnvio, projetoDoEnvio, retirarDoEnvio, type ResultadoEnvio } from "@/lib/testemunho/envio";
import { CANCELAMENTO_ENVIO_SCHEMA, DESPACHO_SCHEMA, RETIRADA_ENVIO_SCHEMA } from "@/lib/testemunho/schema";

/** Envio de testemunhos ao laboratório (0244). Regras em `lib/testemunho/envio.ts`; o banco confere tudo de novo. */

export type DespachoActionState = { ok: true; id: string } | { ok: false; error: string; fieldErrors?: Record<string, string> };

const ROTA = "/sondagens/testemunho/envios";
const SO_GESTOR = "Só o gestor ou o administrador retira peça ou cancela um envio.";
const NAO_ENCONTRADO = "Envio não encontrado ou sem permissão.";

export async function despacharEnvioAction(dados: unknown): Promise<DespachoActionState> {
  await requireUser();
  const v = DESPACHO_SCHEMA.safeParse(dados);
  if (!v.success) return { ok: false, error: "Verifique os campos.", fieldErrors: fieldErrorsFirstOf(v.error.issues) };

  // A concessão vem do contexto da obra ativa no servidor, nunca do navegador.
  const { projetoId } = await getActiveObraContext();
  if (!projetoId) return { ok: false, error: "Selecione uma obra com concessão para despachar." };
  if (!(await podeEscreverConcessao(projetoId))) return { ok: false, error: SO_CONSULTA };

  const r = await despacharEnvio(projetoId, v.data);
  if (r.ok) revalidatePath(ROTA, "layout");
  return r;
}

export async function retirarDoEnvioAction(envioId: string, sondagemId: string, motivo: string): Promise<ResultadoEnvio> {
  await requireUser();
  const v = RETIRADA_ENVIO_SCHEMA.safeParse({ envioId, sondagemId, motivo });
  if (!v.success) return { ok: false, error: v.error.issues[0]?.message ?? "Verifique os campos." };
  const projetoId = await projetoDoEnvio(v.data.envioId);
  if (!projetoId) return { ok: false, error: NAO_ENCONTRADO };
  if (!(await podeCancelarRemessa(projetoId))) return { ok: false, error: SO_GESTOR };

  const r = await retirarDoEnvio(v.data.envioId, v.data.sondagemId, v.data.motivo);
  if (r.ok) revalidatePath(ROTA, "layout");
  return r;
}

export async function cancelarEnvioAction(envioId: string, motivo: string): Promise<ResultadoEnvio> {
  await requireUser();
  const v = CANCELAMENTO_ENVIO_SCHEMA.safeParse({ envioId, motivo });
  if (!v.success) return { ok: false, error: v.error.issues[0]?.message ?? "Verifique os campos." };
  const projetoId = await projetoDoEnvio(v.data.envioId);
  if (!projetoId) return { ok: false, error: NAO_ENCONTRADO };
  if (!(await podeCancelarRemessa(projetoId))) return { ok: false, error: SO_GESTOR };

  const r = await cancelarEnvio(v.data.envioId, v.data.motivo);
  if (r.ok) revalidatePath(ROTA, "layout");
  return r;
}
