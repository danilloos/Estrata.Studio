import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * `podeAnexarFotoAplicacao(aplicação)` espelha `pode_anexar_foto_aplicacao(aplicação)` (migration 0189): quem escreve na
 * obra, ou o autor do registro quando é apontador ou fiscal da usina. Painel de fotos e action usam a mesma função; erro
 * na RPC nega. A regra por papel e por autor é provada em banco (casos C800 a C806 da suíte de acesso).
 */
const rpcMock = vi.fn();
vi.mock("@/lib/supabase-server", () => ({
  createServerClient: async () => ({ rpc: rpcMock }),
}));
vi.mock("next/headers", () => ({
  cookies: () => ({ get: () => undefined, set: () => {}, delete: () => {} }),
}));
vi.mock("next/navigation", () => ({ redirect: vi.fn() }));

import { podeAnexarFotoAplicacao, SO_QUEM_REGISTROU_FOTOS } from "../auth";

describe("podeAnexarFotoAplicacao", () => {
  beforeEach(() => vi.clearAllMocks());

  it("chama a função do banco com a aplicação", async () => {
    rpcMock.mockResolvedValue({ data: true, error: null });
    expect(await podeAnexarFotoAplicacao("ap-1")).toBe(true);
    expect(rpcMock).toHaveBeenCalledWith("pode_anexar_foto_aplicacao", { p_aplicacao: "ap-1" });
  });

  it("nega quando o banco nega, dá erro ou falta o id", async () => {
    rpcMock.mockResolvedValue({ data: false, error: null });
    expect(await podeAnexarFotoAplicacao("ap-1")).toBe(false);
    rpcMock.mockResolvedValue({ data: true, error: { message: "boom" } });
    expect(await podeAnexarFotoAplicacao("ap-1")).toBe(false);
    expect(await podeAnexarFotoAplicacao("")).toBe(false);
  });

  it("a frase da regra é a do dono", () => {
    expect(SO_QUEM_REGISTROU_FOTOS).toBe(
      "As fotos desta aplicação são anexadas por quem a registrou, pelo gestor ou pelo operador.",
    );
  });
});
