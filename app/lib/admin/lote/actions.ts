"use server";

import { revalidatePath } from "next/cache";
import { createServerClient } from "@/lib/supabase-server";
import { createAdminClient } from "@/lib/supabase-admin";
import { logger } from "@/lib/logger";
import { erroDeCampo } from "@/lib/form/field-errors";
import { loteConcessaoFormSchema } from "../schema";
import { MSG_ROTULO_LOTE, rotuloLoteSchema } from "../trecho/schema";
import { mensagemErroBanco } from "@/lib/db/erro";
import { NEGADO, type AdminActionState } from "../_shared";
import { autorizar, podeAdministrar } from "@/lib/auth";

/**
 * Actions do Lote de concessão (T-166).
 *
 * Segue o invariante de `../_shared.ts`: a escrita usa `service_role`, que
 * IGNORA a RLS — então a autorização é desta action, não do banco:
 *   1. contexto resolvido com o client normal (sujeito a RLS);
 *   2. a concessão alvo precisa ser visível ao autor por esse client, senão
 *      um admin do tenant A criaria lote na concessão do tenant B forjando o
 *      `projeto_id` no POST;
 *   3. só então o admin client escreve, com `tenant_id` vindo do contexto e
 *      nunca do formulário.
 */
export async function criarLoteConcessaoAction(input: unknown): Promise<AdminActionState> {
  const ctx = await autorizar();
  if (!podeAdministrar(ctx)) return NEGADO;
  if (!ctx!.tenantId) return NEGADO;

  const parsed = loteConcessaoFormSchema.safeParse(input);
  if (!parsed.success) return erroDeCampo<AdminActionState>(parsed.error);

  const supabase = await createServerClient();
  const { data: projeto } = await supabase
    .from("projeto")
    .select("id")
    .eq("id", parsed.data.projeto_id)
    .maybeSingle();
  if (!projeto) return NEGADO;

  const admin = createAdminClient();
  const { error } = await admin.from("lote_concessao").insert({
    tenant_id: ctx!.tenantId,
    projeto_id: parsed.data.projeto_id,
    codigo: parsed.data.codigo,
    descricao: parsed.data.descricao,
    criado_por: ctx!.userId,
  });

  if (error) {
    logger.error({ err: error }, "[admin.criarLoteConcessaoAction]");
    if ((error as { code?: string }).code === "23505") {
      return {
        ok: false,
        error: "Já existe um lote com este código nesta concessão.",
        fieldErrors: { codigo: "Código já em uso nesta concessão." },
      };
    }
    return { ok: false, error: "Falha ao criar o lote. Tente novamente; se persistir, contate o suporte." };
  }

  revalidatePath("/admin/lotes");
  return { ok: true };
}

/**
 * T-281 (DECISÃO-124) — "Como o cliente chama os lotes": a palavra do primeiro
 * nível da escolha de obra (ex.: "Zona" para a Concessionária Exemplo). Mesma regra de
 * autorização acima; o CHECK da 0166 (2 a 30 caracteres) é a rede.
 */
export async function salvarRotuloLoteAction(projetoId: string, rotulo: unknown): Promise<AdminActionState> {
  const ctx = await autorizar();
  if (!podeAdministrar(ctx)) return NEGADO;
  if (!ctx!.tenantId) return NEGADO;

  const parsed = rotuloLoteSchema.safeParse(rotulo);
  if (!parsed.success) {
    return { ok: false, error: MSG_ROTULO_LOTE, fieldErrors: { rotulo_lote: parsed.error.issues[0]?.message ?? MSG_ROTULO_LOTE } };
  }

  const supabase = await createServerClient();
  const { data: projeto } = await supabase.from("projeto").select("id").eq("id", projetoId).maybeSingle();
  if (!projeto) return NEGADO;

  const { error } = await createAdminClient().from("projeto").update({ rotulo_lote: parsed.data }).eq("id", projetoId);
  if (error) {
    logger.error({ err: error }, "[admin.salvarRotuloLoteAction]");
    return {
      ok: false,
      error: mensagemErroBanco(error, {
        checagem: MSG_ROTULO_LOTE,
        padrao: "Falha ao salvar a palavra do lote. Tente novamente; se persistir, contate o suporte.",
      }),
    };
  }

  revalidatePath("/admin/implantacao");
  revalidatePath("/obras");
  return { ok: true };
}
