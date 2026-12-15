import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * Campo, segunda rodada: `/lotes` (lista e detalhe) abre para quem vê relatórios ou para o fiscal da usina.
 * `podeVerLotes` é essa decisão, num ponto só: a guarda de `/lotes`, o atalho "Novo lote" da tela inicial e o
 * botão "Ver lote" de `/campo` usam a mesma função.
 */

const rpcMock = vi.fn();
vi.mock("@/lib/supabase-server", () => ({
  createServerClient: async () => ({ rpc: rpcMock }),
}));
vi.mock("next/headers", () => ({
  cookies: () => ({ get: () => undefined, set: () => {}, delete: () => {} }),
}));
vi.mock("next/navigation", () => ({ redirect: vi.fn() }));
vi.mock("@/lib/logger", () => ({ logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn() } }));

import { podeVerLotes } from "../auth";

function responde(relatorios: boolean, fiscal: boolean) {
  rpcMock.mockImplementation(async (fn: string) => {
    if (fn === "pode_ver_relatorios") return { data: relatorios, error: null };
    if (fn === "pode_fiscalizar_usina") return { data: fiscal, error: null };
    return { data: null, error: { code: "XX000", message: "rpc inesperada" } };
  });
}

describe("podeVerLotes", () => {
  beforeEach(() => rpcMock.mockReset());

  it("apontador (nem relatórios nem fiscal da usina): não", async () => {
    responde(false, false);
    expect(await podeVerLotes("obra-1")).toBe(false);
  });

  it("quem vê relatórios: sim, sem perguntar se é fiscal", async () => {
    responde(true, false);
    expect(await podeVerLotes("obra-1")).toBe(true);
    expect(rpcMock).not.toHaveBeenCalledWith("pode_fiscalizar_usina", expect.anything());
  });

  it("fiscal da usina sem relatórios: sim", async () => {
    responde(false, true);
    expect(await podeVerLotes("obra-1")).toBe(true);
  });

  it("erro nas duas consultas: nega", async () => {
    rpcMock.mockResolvedValue({ data: null, error: { code: "XX000", message: "falha" } });
    expect(await podeVerLotes("obra-1")).toBe(false);
  });
});
