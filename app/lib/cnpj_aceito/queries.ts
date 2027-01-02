import "server-only";
/**
 * Queries da lista de CNPJ aceitos como destinatário da nota fiscal (0275, `tenant_cnpj_aceito`).
 *
 * A RLS deixa todo o cliente ler e só o administrador do cliente incluir e apagar (`is_tenant_admin()`); o
 * `tenant_id` é resolvido no servidor, nunca vem do formulário. A leitura é usada também pela tela da nota.
 */

import { logger } from "@/lib/logger";
import { mensagemErroBanco, type MensagensErroBanco } from "@/lib/db/erro";
import { createServerClient } from "@/lib/supabase-server";
import { resolveTenantId } from "@/lib/tenant";
import { requireUser } from "@/lib/auth";
import type { CnpjAceitoLinha, CnpjAceitoValores } from "./schema";

type Resultado = { ok: true } | { ok: false; error: string };

const MSG_ERRO: MensagensErroBanco = {
  rls: "Só o administrador da empresa muda a lista de CNPJ aceitos.",
  duplicado: "Este CNPJ já está na lista.",
  checagem: "Confira o CNPJ (14 dígitos) e a razão social.",
  padrao: "Não foi possível salvar a lista agora. Tente de novo.",
};

/** `null` = a leitura falhou (nunca confundir com lista vazia: lista vazia recusa toda nota por arquivo). */
export async function listarCnpjAceitos(): Promise<CnpjAceitoLinha[] | null> {
  const supabase = await createServerClient();
  const { data, error } = await supabase
    .from("tenant_cnpj_aceito")
    .select("id, cnpj, razao_social, criado_em")
    .order("razao_social", { ascending: true });
  if (error) {
    logger.warn({ err: error }, "[cnpj_aceito.listarCnpjAceitos]");
    return null;
  }
  return (data ?? []) as unknown as CnpjAceitoLinha[];
}

export async function incluirCnpjAceito(v: CnpjAceitoValores): Promise<Resultado> {
  const supabase = await createServerClient();
  const user = await requireUser();
  const tenantId = await resolveTenantId(supabase, user.id);
  if (!tenantId) {
    return { ok: false, error: "Não foi possível confirmar sua sessão. Atualize a página; se continuar, saia e entre novamente." };
  }
  const { error } = await supabase
    .from("tenant_cnpj_aceito")
    .insert({ tenant_id: tenantId, cnpj: v.cnpj, razao_social: v.razao_social, criado_por: user.id });
  if (error) {
    logger.warn({ err: error }, "[cnpj_aceito.incluirCnpjAceito]");
    return { ok: false, error: mensagemErroBanco(error, MSG_ERRO) };
  }
  return { ok: true };
}

export async function removerCnpjAceito(id: string): Promise<Resultado> {
  const supabase = await createServerClient();
  await requireUser();
  const { error } = await supabase.from("tenant_cnpj_aceito").delete().eq("id", id);
  if (error) {
    logger.warn({ err: error }, "[cnpj_aceito.removerCnpjAceito]");
    return { ok: false, error: mensagemErroBanco(error, MSG_ERRO) };
  }
  return { ok: true };
}
