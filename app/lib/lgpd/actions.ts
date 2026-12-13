"use server";

import { requireUser } from "@/lib/auth";
import { MSG_OPERADOR_NAO_CONFIGURADO, operadorConfigurado } from "@/lib/instalacao/servidor";
import { gravarAceiteTermos } from "./aceite";
import { getClienteDoConvite } from "./politica_queries";
import { AceiteSchema, MSG_ACEITE_OBRIGATORIO } from "./termos";

export type AceiteActionState = { ok: true } | { ok: false; error: string };

/**
 * Aceite da política do cliente por quem já tem conta (T-259, T-269): tela `/aceite`, mostrada quando não há
 * aceite da versão vigente. As duas caixas valem no servidor; o usuário vem da sessão.
 */
export async function aceitarTermosAction(aceite: { politica: boolean; maior18: boolean }): Promise<AceiteActionState> {
  const user = await requireUser();
  if (!operadorConfigurado()) return { ok: false, error: MSG_OPERADOR_NAO_CONFIGURADO };
  if (!AceiteSchema.safeParse(aceite).success) return { ok: false, error: MSG_ACEITE_OBRIGATORIO };
  if (!(await gravarAceiteTermos(user.id))) {
    return { ok: false, error: "Não foi possível registrar o aceite agora. Tente de novo." };
  }
  return { ok: true };
}

/** Cliente de quem recebeu o convite (token de uso único), para a caixa de aceite mostrar nome e link. */
export async function clienteDoConviteAction(token: string): Promise<{ nome: string; slug: string } | null> {
  return getClienteDoConvite(token);
}
