"use server";

import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { setActiveObraIdAction } from "./actions";

/**
 * Entrar numa obra por formulário nativo: funciona antes de a parte interativa da página carregar
 * (o navegador envia o formulário sozinho). Depois de carregar, o `onSubmit` da tela cancela o envio
 * e segue o caminho com mensagem de erro; aqui, em falha, volta para a lista.
 */
export async function entrarNaObraDoForm(formData: FormData): Promise<void> {
  await requireUser();
  const obraId = String(formData.get("obraId") ?? "");
  const destino = String(formData.get("destino") ?? "/home");
  const r = await setActiveObraIdAction(obraId, destino);
  if (r && !r.ok) redirect("/obras");
}
