import "server-only";
import { createServerClient } from "@/lib/supabase-server";
import { logger } from "@/lib/logger";

/**
 * Replace-all dos vínculos "tipos de ensaio" de equipamento e laboratório:
 * apaga os antigos e insere os novos (idempotente por form submit). Falso = não gravou.
 */
export async function replaceTiposEnsaio(
  supabase: Awaited<ReturnType<typeof createServerClient>>,
  tabela: "equipamento_tipo_ensaio" | "laboratorio_tipo_ensaio",
  coluna: "equipamento_id" | "laboratorio_id",
  tenantId: string,
  donoId: string,
  tipos: readonly string[]
): Promise<boolean> {
  const apagar = await supabase.from(tabela).delete().eq(coluna, donoId);
  if (apagar.error) {
    logger.warn({ err: apagar.error }, `[${tabela}.replaceTiposEnsaio]`);
    return false;
  }
  if (tipos.length === 0) return true;

  const rows = tipos.map((tipo_ensaio) => ({
    tenant_id: tenantId,
    [coluna]: donoId,
    tipo_ensaio,
  }));
  const { error } = await supabase.from(tabela).insert(rows);
  if (error) {
    logger.warn({ err: error }, `[${tabela}.replaceTiposEnsaio]`);
    return false;
  }
  return true;
}

export const MSG_TIPOS_NAO_GRAVADOS =
  "O cadastro foi gravado, mas os tipos de ensaio não. Abra o cadastro na lista e grave de novo.";
