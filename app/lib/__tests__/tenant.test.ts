import { describe, expect, it, vi } from "vitest";
import { resolveTenantId } from "@/lib/tenant";
import type { QueryClient } from "@/lib/db/types";

/** Cliente falso: `from("app_user")` devolve `linha`; `rpc` devolve `rpcData`. */
function cliente(linha: { tenant_id: string } | null, rpcData: unknown = null) {
  const rpc = vi.fn().mockResolvedValue({ data: rpcData, error: null });
  const supabase = {
    from: () => ({
      select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: linha }) }) }),
    }),
    rpc,
  } as unknown as QueryClient;
  return { supabase, rpc };
}

describe("resolveTenantId", () => {
  it("usa a linha de app_user quando visível (sem chamar rpc)", async () => {
    const { supabase, rpc } = cliente({ tenant_id: "t-proprio" });
    expect(await resolveTenantId(supabase, "u1")).toBe("t-proprio");
    expect(rpc).not.toHaveBeenCalled();
  });

  it("admin de plataforma assumindo outro tenant: a própria linha some pela RLS → usa current_tenant_id()", async () => {
    const { supabase, rpc } = cliente(null, "t-assumido");
    expect(await resolveTenantId(supabase, "u1")).toBe("t-assumido");
    expect(rpc).toHaveBeenCalledWith("current_tenant_id");
  });

  it("sem linha e sem tenant no rpc → null", async () => {
    const { supabase } = cliente(null, null);
    expect(await resolveTenantId(supabase, "u1")).toBeNull();
  });
});
