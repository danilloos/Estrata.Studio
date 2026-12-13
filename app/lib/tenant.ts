import type { QueryClient } from "@/lib/db/types";

/**
 * Resolução de tenant — T-116 (2026-09-04).
 *
 * Extraído de 22 cópias byte-idênticas espalhadas pelos `lib/*\/queries.ts`
 * (e `plano_controle/actions.ts`).
 *
 * **Por que módulo próprio e não `supabase-server.ts`:** a primeira tentativa
 * colocou esta função lá, junto do client que ela recebe — e quebrou 73
 * testes. Os testes mockam `@/lib/supabase-server` inteiro (é a borda de I/O
 * do app), então `resolveTenantId` virava `undefined` no mock. O erro de
 * desenho é o mesmo que o sintoma denuncia: `supabase-server` é a **fábrica
 * de client**; isto aqui é uma **query** que roda através do client recebido.
 * Módulo separado mantém a query real sob teste — exatamente como era quando
 * a função vivia local em cada `queries.ts`.
 */

/**
 * `tenant_id` do usuário a partir de `app_user`.
 *
 * Retorna `null` quando o usuário não tem linha em `app_user` (ou a query
 * falha) — os callers já tratam `null` como "sem tenant". Não lança.
 */
export async function resolveTenantId(
  supabase: QueryClient,
  userId: string
): Promise<string | null> {
  const { data } = await supabase
    .from("app_user")
    .select("tenant_id")
    .eq("id", userId)
    .maybeSingle();
  if (data?.tenant_id) return data.tenant_id as string;

  // Admin de plataforma assumindo outro tenant (mig 0090): a RLS esconde a linha
  // `app_user` dele (pertence ao tenant de origem). `current_tenant_id()` já
  // devolve o tenant ativo, impersonação incluída. Quem não é platform admin
  // recebe o mesmo valor que a query acima ou null.
  try {
    const { data: ativo } = await supabase.rpc("current_tenant_id");
    return (ativo as string | null) ?? null;
  } catch {
    return null; // contrato da função: não lança
  }
}
