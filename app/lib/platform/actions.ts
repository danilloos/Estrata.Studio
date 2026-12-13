"use server";

import { z } from "@/lib/zod";
import { createServerClient } from "@/lib/supabase-server";
import { logger } from "@/lib/logger";
import { classificarErroBanco } from "@/lib/db/erro";
import { clearActiveObraId } from "@/lib/auth";
import { getPlatformContexto } from "./queries";
import { clearClienteAssumido, getAssuncaoId, setClienteAssumido } from "./cliente_cookie";
import { motivoAssuncaoSchema, type FimAssuncaoTipo, type MotivoAssuncaoInput } from "./schema";

export interface AssumeTenantState {
  ok: boolean;
  error?: string;
}

const TENANT_ID_SCHEMA = z.string().guid();

/** T-262: grava o fim exato da assunção aberta neste navegador. Falha não trava a troca (cai em "expiração"). */
async function encerrarAssuncaoAberta(
  supabase: Awaited<ReturnType<typeof createServerClient>>,
  tipo: FimAssuncaoTipo
): Promise<void> {
  const id = await getAssuncaoId();
  if (!id) return;
  const { error } = await supabase.rpc("platform_assuncao_encerrar", { p_id: id, p_tipo: tipo });
  if (error) logger.warn({ err: error }, "[platform] encerrarAssuncao: rpc");
}

/**
 * T-75 — Platform admin assume o contexto de outro tenant.
 *
 * T-209b (SPECS §Master-Admin §12): o cliente assumido vive num cookie POR
 * NAVEGADOR (`pavicycle_cliente_assumido`), que `createServerClient` repassa ao
 * Data API como `X-Cliente-Assumido`; `current_tenant_id()` o honra só para
 * platform admin e cliente ativo. A RPC `platform_assumir_tenant` (SECURITY
 * DEFINER) apenas VALIDA (Master + cliente ativo) e grava o "último cliente" —
 * por isso o cookie só é gravado depois que ela responde ok. Basta
 * re-renderizar: o header vai em toda chamada seguinte.
 */
export async function assumeTenantAction(
  tenantId: string,
  motivo: MotivoAssuncaoInput
): Promise<AssumeTenantState> {
  const parsed = TENANT_ID_SCHEMA.safeParse(tenantId);
  if (!parsed.success) {
    return { ok: false, error: "ID de tenant inválido." };
  }
  const m = motivoAssuncaoSchema.safeParse(motivo);
  if (!m.success) {
    return { ok: false, error: m.error.issues[0]?.message ?? "Informe o motivo." };
  }

  const supabase = await createServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return { ok: false, error: "Não autenticado." };
  }

  const { data: assuncaoId, error } = await supabase.rpc("platform_assumir_tenant", {
    p_tenant_id: parsed.data,
    p_motivo_tipo: m.data.tipo,
    p_motivo_texto: m.data.texto ?? null,
  });
  if (error) {
    if (classificarErroBanco(error) === "rls") {
      return {
        ok: false,
        error: "Apenas administradores de plataforma podem assumir outro tenant.",
      };
    }
    if (error.code === "P0002") {
      return { ok: false, error: "Tenant inexistente ou inativo." };
    }
    logger.error({ err: error }, "[platform] assumeTenantAction: rpc");
    return { ok: false, error: "Falha ao trocar de cliente. Atualize a página e tente novamente." };
  }

  // Trocar de cliente fecha a assunção anterior deste navegador (a nova já existe).
  await encerrarAssuncaoAberta(supabase, "trocou");
  await setClienteAssumido(parsed.data, typeof assuncaoId === "string" ? assuncaoId : null);
  return { ok: true };
}

/**
 * T-209 — troca o cliente ativo do Master Admin (seletor da barra, tela
 * /clientes). Escolher o cliente de origem equivale a "voltar". A obra ativa
 * é do cliente anterior, então sai junto (SPECS §Master-Admin F4).
 */
export async function trocarClienteAction(
  tenantId: string,
  motivo?: MotivoAssuncaoInput
): Promise<AssumeTenantState> {
  const parsed = TENANT_ID_SCHEMA.safeParse(tenantId);
  if (!parsed.success) {
    return { ok: false, error: "ID de tenant inválido." };
  }

  const pc = await getPlatformContexto();
  const r =
    pc && parsed.data === pc.origem.id
      ? await returnToOwnTenantAction()
      : motivo
        ? await assumeTenantAction(parsed.data, motivo)
        : { ok: false, error: "Informe o motivo para assumir o cliente." };
  if (r.ok) await clearActiveObraId();
  return r;
}

/**
 * Volta para o cliente de origem: apaga o cookie DESTE navegador e grava o fim
 * da assunção (T-262). Outras sessões do mesmo Master não são afetadas (T-209b).
 */
export async function returnToOwnTenantAction(): Promise<AssumeTenantState> {
  const supabase = await createServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return { ok: false, error: "Não autenticado." };
  }

  await encerrarAssuncaoAberta(supabase, "voltou");
  await clearClienteAssumido();
  return { ok: true };
}
