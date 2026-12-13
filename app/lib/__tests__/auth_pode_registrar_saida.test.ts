import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * T-250 fatia 4a: `podeRegistrarSaida`, `podeEncerrarRetencao` e `podeVerMotorista`
 * espelham `pode_registrar_saida(usina)`, `pode_encerrar_retencao(usina)` e
 * `pode_ver_motorista()` (migration 0138). Botão e action usam as mesmas funções
 * (SEC-5 item 4); erro na RPC nega.
 */
const rpcMock = vi.fn();
vi.mock("@/lib/supabase-server", () => ({
  createServerClient: async () => ({ rpc: rpcMock }),
}));
vi.mock("next/headers", () => ({
  cookies: () => ({ get: () => undefined, set: () => {}, delete: () => {} }),
}));
vi.mock("next/navigation", () => ({ redirect: vi.fn() }));

import { podeEncerrarRetencao, podeRegistrarSaida, podeResolverConferencia, podeVerMotorista } from "../auth";

describe("podeRegistrarSaida / podeEncerrarRetencao / podeVerMotorista", () => {
  beforeEach(() => vi.clearAllMocks());

  it("chamam as funções do banco", async () => {
    rpcMock.mockResolvedValue({ data: true, error: null });
    expect(await podeRegistrarSaida("u-1")).toBe(true);
    expect(rpcMock).toHaveBeenCalledWith("pode_registrar_saida", { p_usina: "u-1" });
    expect(await podeEncerrarRetencao("u-1")).toBe(true);
    expect(rpcMock).toHaveBeenCalledWith("pode_encerrar_retencao", { p_usina: "u-1" });
    expect(await podeVerMotorista()).toBe(true);
    expect(rpcMock).toHaveBeenCalledWith("pode_ver_motorista");
  });

  it("negam quando o banco nega ou dá erro", async () => {
    rpcMock.mockResolvedValue({ data: false, error: null });
    expect(await podeRegistrarSaida("u-1")).toBe(false);
    expect(await podeVerMotorista()).toBe(false);
    rpcMock.mockResolvedValue({ data: true, error: { message: "boom" } });
    expect(await podeEncerrarRetencao("u-1")).toBe(false);
    expect(await podeVerMotorista()).toBe(false);
  });

  it("T-250.5: podeResolverConferencia espelha pode_resolver_conferencia (gestor/admin); erro nega", async () => {
    rpcMock.mockResolvedValue({ data: true, error: null });
    expect(await podeResolverConferencia("u-1")).toBe(true);
    expect(rpcMock).toHaveBeenCalledWith("pode_resolver_conferencia", { p_usina: "u-1" });
    rpcMock.mockResolvedValue({ data: true, error: { message: "boom" } });
    expect(await podeResolverConferencia("u-1")).toBe(false);
  });

  it("sem usina nega sem consultar", async () => {
    expect(await podeRegistrarSaida("")).toBe(false);
    expect(rpcMock).not.toHaveBeenCalled();
  });
});
