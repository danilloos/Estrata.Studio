"use server";

import { redirect } from "next/navigation";
import { createServerClient } from "./supabase-server";
import { clearActiveObraId } from "./auth";
import { logger } from "./logger";
import { proximoCaminhoSeguro } from "./domain/obra/escolha";
import { MOTIVO_INATIVIDADE } from "./session-timeout";
import { clearClienteAssumido, getAssuncaoId } from "./platform/cliente_cookie";

/**
 * Server Action — logout completo.
 *
 * 1. Limpa cookie de obra ativa (`pavicycle_obra_id`) e o cliente assumido do
 *    Master Admin (T-209b) — só os cookies DESTE navegador; outros ficam como estão.
 * 2. Chama supabase.auth.signOut() para invalidar a sessão server-side.
 * 3. Redirect para /login.
 *
 * O browser-side também precisa limpar cookies do Supabase (sb-*-token).
 * Como o middleware roda em todo request, ao chegar em /login o session
 * refresh vai perceber que não há usuário e apenas renderizar a tela de login.
 */
export async function logoutAction(voltarPara?: unknown): Promise<void> {
  // `<form action={logoutAction}>` passa FormData; só texto conta como tela de origem.
  const next = typeof voltarPara === "string" ? voltarPara : null;
  const supabase = await createServerClient();
  // T-262: grava o fim exato da assunção do Master ANTES de apagar o cookie e a sessão.
  const assuncaoId = await getAssuncaoId();
  if (assuncaoId) {
    const { error } = await supabase.rpc("platform_assuncao_encerrar", { p_id: assuncaoId, p_tipo: "logout" });
    if (error) logger.warn({ err: error }, "[logout] encerrar assunção");
  }
  await clearActiveObraId();
  await clearClienteAssumido();
  await supabase.auth.signOut();
  // Por inatividade o cliente manda a tela de origem: o login volta a ela depois de entrar.
  if (next !== null) {
    redirect(`/login?motivo=${MOTIVO_INATIVIDADE}&next=${encodeURIComponent(proximoCaminhoSeguro(next))}`);
  }
  redirect("/login");
}

/** T-262 (DECISÃO-98): resumo do que a pessoa descartou ao sair com registro de erro permanente. */
export interface ResumoDescarte {
  total: number;
  /** contagem por tipo de operação (`kind`); nunca o conteúdo. */
  tipos: Record<string, number>;
}

/**
 * Registra no log do servidor que a pessoa descartou registros com erro
 * permanente ao sair. Só contagem e tipos + id do usuário: sem dado do conteúdo.
 */
export async function registrarDescarteAction(resumo: ResumoDescarte): Promise<void> {
  const supabase = await createServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  const tipos: Record<string, number> = {};
  for (const [k, v] of Object.entries(resumo.tipos ?? {}).slice(0, 30)) {
    if (typeof v === "number" && Number.isFinite(v)) tipos[String(k).slice(0, 60)] = v;
  }
  logger.warn(
    { userId: user?.id ?? null, total: Number(resumo.total) || 0, tipos },
    "[logout] registros com erro permanente descartados pelo usuário"
  );
}
