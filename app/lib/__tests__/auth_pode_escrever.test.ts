import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * T-214 D2 (DECISÃO-32 item 7): `podeEscrever` espelha `pode_escrever_obra`
 * (migration 0112) — a UI esconde o que o banco já bloqueia para o `leitor`.
 */

const rpcMock = vi.fn();
vi.mock("@/lib/supabase-server", () => ({
  createServerClient: async () => ({ rpc: rpcMock }),
}));

let cookieValue: string | undefined;
vi.mock("next/headers", () => ({
  cookies: () => ({
    get: () => (cookieValue === undefined ? undefined : { value: cookieValue }),
    set: () => {},
    delete: () => {},
  }),
}));
vi.mock("next/navigation", () => ({ redirect: vi.fn() }));

import { podeEscrever } from "../auth";

describe("podeEscrever", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    cookieValue = "obra-ativa";
  });

  it("consulta pode_escrever_obra com a obra informada", async () => {
    rpcMock.mockResolvedValue({ data: true, error: null });
    expect(await podeEscrever("obra-x")).toBe(true);
    expect(rpcMock).toHaveBeenCalledWith("pode_escrever_obra", { p_obra: "obra-x" });
  });

  it("sem argumento usa a obra ativa do cookie", async () => {
    rpcMock.mockResolvedValue({ data: true, error: null });
    await podeEscrever();
    expect(rpcMock).toHaveBeenCalledWith("pode_escrever_obra", { p_obra: "obra-ativa" });
  });

  it("leitor (banco devolve false) não escreve", async () => {
    rpcMock.mockResolvedValue({ data: false, error: null });
    expect(await podeEscrever("obra-x")).toBe(false);
  });

  it("erro da RPC nega por padrão", async () => {
    rpcMock.mockResolvedValue({ data: null, error: { message: "boom" } });
    expect(await podeEscrever("obra-x")).toBe(false);
  });

  it("sem obra ativa nem argumento nega sem consultar o banco", async () => {
    cookieValue = undefined;
    expect(await podeEscrever()).toBe(false);
    expect(rpcMock).not.toHaveBeenCalled();
  });
});
