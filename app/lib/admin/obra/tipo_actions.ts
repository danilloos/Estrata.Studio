"use server";

import { revalidatePath } from "next/cache";
import { z } from "@/lib/zod";
import { createServerClient } from "@/lib/supabase-server";
import { createAdminClient } from "@/lib/supabase-admin";
import { logger } from "@/lib/logger";
import { erroDeCampo } from "@/lib/form/field-errors";
import { colideComCatalogo } from "@/lib/domain/malha/tipos_obra";
import { tipoObraClienteFormSchema } from "../schema";
import { NEGADO, type AdminActionState } from "../_shared";
import { autorizar, podeAdministrar } from "@/lib/auth";

/**
 * Tipos de obra próprios do cliente (`tipo_obra_cliente`, mig 0082) —
 * T-169 f6, §3.3.
 *
 * O código não pode colidir com chave do catálogo fixo (`colideComCatalogo` —
 * o catálogo é TS, o banco não o conhece) nem repetir-se no tenant
 * (UNIQUE — 23505 traduzido). Arquivar é soft-delete (`excluido_em`): as
 * obras que já usam o tipo continuam válidas (FK `on delete set null` só
 * dispararia num DELETE físico, que aqui não existe); a RLS esconde o tipo
 * arquivado dos selects.
 */
export async function criarTipoObraClienteAction(input: unknown): Promise<AdminActionState> {
  const ctx = await autorizar();
  if (!podeAdministrar(ctx) || !ctx!.tenantId) return NEGADO;

  const parsed = tipoObraClienteFormSchema.safeParse(input);
  if (!parsed.success) return erroDeCampo<AdminActionState>(parsed.error);
  const tipo = parsed.data;

  if (colideComCatalogo(tipo.codigo)) {
    return {
      ok: false,
      error: "Código reservado pelo catálogo.",
      fieldErrors: { codigo: `"${tipo.codigo}" já é um tipo do catálogo fixo — escolha outro código.` },
    };
  }

  const { error } = await createAdminClient().from("tipo_obra_cliente").insert({
    tenant_id: ctx!.tenantId,
    codigo: tipo.codigo,
    nome: tipo.nome,
    familia: tipo.familia,
  });

  if (error) {
    if ((error as { code?: string }).code === "23505") {
      return {
        ok: false,
        error: "Código já em uso no seu cliente.",
        fieldErrors: { codigo: "Já existe um tipo com este código (arquivado ou ativo)." },
      };
    }
    logger.error({ err: error }, "[admin.criarTipoObraClienteAction]");
    return { ok: false, error: "Falha ao criar o tipo. Tente novamente." };
  }

  revalidatePath("/admin/implantacao");
  revalidatePath("/admin/tipos-obra");
  return { ok: true };
}

export async function salvarTipoObraClienteAction(
  tipoId: string,
  input: unknown
): Promise<AdminActionState> {
  const ctx = await autorizar();
  if (!podeAdministrar(ctx)) return NEGADO;
  if (!z.string().guid().safeParse(tipoId).success) return NEGADO;

  const parsed = tipoObraClienteFormSchema.safeParse(input);
  if (!parsed.success) return erroDeCampo<AdminActionState>(parsed.error);
  const tipo = parsed.data;

  if (colideComCatalogo(tipo.codigo)) {
    return {
      ok: false,
      error: "Código reservado pelo catálogo.",
      fieldErrors: { codigo: `"${tipo.codigo}" já é um tipo do catálogo fixo — escolha outro código.` },
    };
  }

  const supabase = await createServerClient();
  const { data: alvo } = await supabase
    .from("tipo_obra_cliente")
    .select("id")
    .eq("id", tipoId)
    .maybeSingle();
  if (!alvo) return NEGADO;

  const { error } = await createAdminClient()
    .from("tipo_obra_cliente")
    .update({ codigo: tipo.codigo, nome: tipo.nome, familia: tipo.familia })
    .eq("id", tipoId);

  if (error) {
    if ((error as { code?: string }).code === "23505") {
      return {
        ok: false,
        error: "Código já em uso no seu cliente.",
        fieldErrors: { codigo: "Já existe um tipo com este código (arquivado ou ativo)." },
      };
    }
    logger.error({ err: error }, "[admin.salvarTipoObraClienteAction]");
    return { ok: false, error: "Falha ao salvar o tipo. Tente novamente." };
  }

  revalidatePath("/admin/implantacao");
  revalidatePath("/admin/tipos-obra");
  return { ok: true };
}

export async function arquivarTipoObraClienteAction(tipoId: string): Promise<AdminActionState> {
  const ctx = await autorizar();
  if (!podeAdministrar(ctx)) return NEGADO;
  if (!z.string().guid().safeParse(tipoId).success) return NEGADO;

  const supabase = await createServerClient();
  const { data: alvo } = await supabase
    .from("tipo_obra_cliente")
    .select("id")
    .eq("id", tipoId)
    .maybeSingle();
  if (!alvo) return NEGADO;

  const { error } = await createAdminClient()
    .from("tipo_obra_cliente")
    .update({ excluido_em: new Date().toISOString() })
    .eq("id", tipoId);

  if (error) {
    logger.error({ err: error }, "[admin.arquivarTipoObraClienteAction]");
    return { ok: false, error: "Falha ao arquivar o tipo. Tente novamente." };
  }

  revalidatePath("/admin/implantacao");
  revalidatePath("/admin/tipos-obra");
  return { ok: true };
}
