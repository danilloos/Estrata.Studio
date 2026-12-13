"use server";

import { revalidatePath } from "next/cache";
import { autorizar, podeAdministrar } from "@/lib/auth";
import { logger } from "@/lib/logger";
import { mensagemErroBanco } from "@/lib/db/erro";
import { erroDeCampo } from "@/lib/form/field-errors";
import { createServerClient } from "@/lib/supabase-server";
import { NEGADO, type AdminActionState } from "@/lib/admin/_shared";
import { PoliticaSchema } from "./politica";

const MSG_ERRO = {
  rls: "Sem permissão para esta operação.",
  checagem: "Confira os campos: algum valor não passou na validação do banco.",
  padrao: "Não foi possível salvar a política agora. Tente de novo.",
};

/**
 * Cadastra uma versão nova da política de privacidade do cliente (T-269, DECISÃO-102). Só o admin do cliente
 * (`podeAdministrar`). Grava pela RLS (policy `tpp_insert`): o banco confere cliente e papel, soma a versão e
 * carimba o autor. Cada gravação sobe a versão; os usuários aceitam de novo na próxima entrada.
 */
export async function salvarPoliticaAction(input: unknown): Promise<AdminActionState> {
  const ctx = await autorizar();
  if (!podeAdministrar(ctx) || !ctx?.tenantId) return NEGADO;

  const parsed = PoliticaSchema.safeParse(input);
  if (!parsed.success) return erroDeCampo<AdminActionState>(parsed.error);
  const d = parsed.data;

  const supabase = await createServerClient();
  const { error } = await supabase.from("tenant_politica_privacidade").insert({
    tenant_id: ctx.tenantId,
    tipo: d.tipo,
    url: d.tipo === "link" ? d.url : null,
    texto: d.tipo === "texto" ? d.texto : null,
    canal_email: d.canal_email,
    encarregado_nome: d.encarregado_nome,
    versao: 1, // o gatilho do banco troca pela próxima versão do cliente
  });
  if (error) {
    logger.warn({ err: error }, "[lgpd] salvarPoliticaAction");
    return { ok: false, error: mensagemErroBanco(error, MSG_ERRO) };
  }
  revalidatePath("/admin/privacidade");
  revalidatePath("/admin");
  return { ok: true };
}
