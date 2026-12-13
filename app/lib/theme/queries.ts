import { createServerClient } from "@/lib/supabase-server";
import { ACCENT_PADRAO_VDC, accentCssVars } from "./accent";

/**
 * T-85 — cor-semente do acento do tenant corrente.
 *
 * RLS resolve o escopo sozinha: a policy `tenant_select` (migration 0000) já
 * limita a linha visível a `id = current_tenant_id()`, então um `select`
 * sem filtro devolve exatamente o tenant do usuário — e, quando um superadmin
 * está impersonando (T-75), devolve o tenant impersonado. O acento acompanha
 * a impersonação de graça, que é o comportamento certo: o superadmin precisa
 * ver a tela como o cliente vê.
 *
 * Qualquer falha (coluna ainda não migrada, sessão sem tenant, erro de rede)
 * cai no padrão VDC. Cor de marca não derruba página.
 */
export async function getTenantAccentSeed(): Promise<string> {
  try {
    const supabase = await createServerClient();
    const { data, error } = await supabase
      .from("tenant")
      .select("cor_acento")
      .maybeSingle();
    if (error || !data?.cor_acento) return ACCENT_PADRAO_VDC;
    return data.cor_acento;
  } catch {
    return ACCENT_PADRAO_VDC;
  }
}

/** Atalho: as 5 CSS vars prontas para injeção inline no shell. */
export async function getTenantAccentVars(): Promise<Record<string, string>> {
  return accentCssVars(await getTenantAccentSeed());
}
