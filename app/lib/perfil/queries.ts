import "server-only";
import { createServerClient } from "@/lib/supabase-server";
import { logger } from "@/lib/logger";
import type { PerfilDados } from "./schema";

export async function getPerfilDados(userId: string): Promise<PerfilDados | null> {
  const supabase = await createServerClient();
  const { data, error } = await supabase
    .from("app_user")
    .select("nome, email, cargo, setor")
    .eq("id", userId)
    .maybeSingle();

  if (error || !data) {
    if (error) logger.warn({ err: error }, "[perfil.getPerfilDados]");
    return null;
  }
  return data as unknown as PerfilDados;
}
