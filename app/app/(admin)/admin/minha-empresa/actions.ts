"use server";

import { revalidatePath } from "next/cache";
import { autorizar, podeAdministrarCliente } from "@/lib/auth";
import { CNPJ_ACEITO_SCHEMA } from "@/lib/cnpj_aceito/schema";
import { incluirCnpjAceito, removerCnpjAceito } from "@/lib/cnpj_aceito/queries";

export type CnpjAceitoState = { ok: true } | { ok: false; error: string } | null;

const SO_ADMIN = "Só o administrador da empresa muda a lista de CNPJ aceitos.";

/** 0275: só o administrador do cliente mantém a lista; o banco confere de novo (`is_tenant_admin()`). */
export async function incluirCnpjAceitoAction(_prev: CnpjAceitoState, formData: FormData): Promise<CnpjAceitoState> {
  if (!podeAdministrarCliente(await autorizar())) return { ok: false, error: SO_ADMIN };
  const dados = CNPJ_ACEITO_SCHEMA.safeParse({
    cnpj: String(formData.get("cnpj") ?? ""),
    razao_social: String(formData.get("razao_social") ?? ""),
  });
  if (!dados.success) return { ok: false, error: dados.error.issues[0]!.message };
  const r = await incluirCnpjAceito(dados.data);
  if (r.ok) revalidatePath("/admin/minha-empresa");
  return r;
}

export async function removerCnpjAceitoAction(id: string): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!podeAdministrarCliente(await autorizar())) return { ok: false, error: SO_ADMIN };
  const r = await removerCnpjAceito(id);
  if (r.ok) revalidatePath("/admin/minha-empresa");
  return r;
}
