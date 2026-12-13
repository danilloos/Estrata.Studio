"use server";

import { revalidatePath } from "next/cache";
import { createAdminClient } from "@/lib/supabase-admin";
import { createServerClient } from "@/lib/supabase-server";
import { logger } from "@/lib/logger";
import { validarArquivoLogo } from "../logo";
import { NEGADO, type AdminActionState } from "../_shared";
import { autorizar, podeAdministrar } from "@/lib/auth";

/**
 * T-210 — logo da concessão (SPECS §Home-Obras §14 L1), aparece no topo de
 * `/obras` e `/painel`. Mesmo bucket público do logo do cliente (`tenant-logos`).
 * A concessão é lida pelo cliente do usuário: sem linha (outro tenant), negado.
 */
export async function uploadProjetoLogoAction(projetoId: string, formData: FormData): Promise<AdminActionState> {
  if (!podeAdministrar(await autorizar())) return NEGADO;

  const supabase = await createServerClient();
  const { data: projeto } = await supabase.from("projeto").select("id, tenant_id").eq("id", projetoId).maybeSingle();
  if (!projeto) return NEGADO;

  const arquivo = await validarArquivoLogo(formData);
  if (!arquivo.ok) return { ok: false, error: arquivo.error };

  const admin = createAdminClient();
  const path = `${(projeto as { tenant_id: string }).tenant_id}/projeto-${projetoId}.${arquivo.ext}`;
  const { error: upErr } = await admin.storage
    .from("tenant-logos")
    .upload(path, arquivo.file, { cacheControl: "3600", upsert: true, contentType: arquivo.contentType });
  if (upErr) {
    logger.error({ err: upErr }, "[admin.uploadProjetoLogoAction] upload");
    return { ok: false, error: "Falha ao enviar o logo. Tente novamente." };
  }

  const { data: pub } = admin.storage.from("tenant-logos").getPublicUrl(path);
  // Mesmo caminho a cada envio (upsert): sem o ?v= o navegador mostraria o antigo.
  const logoUrl = `${pub.publicUrl}?v=${Date.now()}`;
  const { error: dbErr } = await admin.from("projeto").update({ logo_url: logoUrl }).eq("id", projetoId);
  if (dbErr) {
    logger.error({ err: dbErr }, "[admin.uploadProjetoLogoAction] db");
    return { ok: false, error: "Logo enviado, mas falhou ao salvar a referência." };
  }

  revalidatePath("/admin/projetos");
  revalidatePath("/obras");
  revalidatePath("/painel");
  return { ok: true };
}
