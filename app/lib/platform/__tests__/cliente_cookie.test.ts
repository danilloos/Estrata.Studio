import { describe, it, expect, vi, beforeEach } from "vitest";

const jar = { get: vi.fn(), set: vi.fn(), delete: vi.fn() };
vi.mock("next/headers", () => ({ cookies: async () => jar }));

import { clearClienteAssumido, setClienteAssumido } from "../cliente_cookie";

describe("cookie do cliente assumido (T-209b)", () => {
  beforeEach(() => vi.clearAllMocks());

  it("grava httpOnly, lax, path /, sem maxAge (some ao fechar o navegador)", async () => {
    await setClienteAssumido("11111111-1111-1111-1111-111111111111");
    expect(jar.set).toHaveBeenCalledWith(
      "pavicycle_cliente_assumido",
      "11111111-1111-1111-1111-111111111111",
      expect.objectContaining({ httpOnly: true, sameSite: "lax", path: "/" })
    );
    expect(jar.set.mock.calls[0][2]).not.toHaveProperty("maxAge");
  });

  it("apaga", async () => {
    await clearClienteAssumido();
    expect(jar.delete).toHaveBeenCalledWith("pavicycle_cliente_assumido");
  });
});

describe("cookie da assunção (T-262)", () => {
  beforeEach(() => vi.clearAllMocks());

  it("grava o id da assunção ao lado do cliente; sem id, apaga o cookie da assunção", async () => {
    const { setClienteAssumido: set, ASSUNCAO_COOKIE } = await import("../cliente_cookie");
    await set("t1", "a1");
    expect(jar.set).toHaveBeenCalledWith(ASSUNCAO_COOKIE, "a1", expect.objectContaining({ httpOnly: true }));
    await set("t1");
    expect(jar.delete).toHaveBeenCalledWith(ASSUNCAO_COOKIE);
  });

  it("limpar apaga os dois cookies; getAssuncaoId lê o valor", async () => {
    const { clearClienteAssumido: limpar, getAssuncaoId } = await import("../cliente_cookie");
    await limpar();
    expect(jar.delete).toHaveBeenCalledTimes(2);
    jar.get.mockReturnValue({ value: "a9" });
    expect(await getAssuncaoId()).toBe("a9");
    jar.get.mockReturnValue(undefined);
    expect(await getAssuncaoId()).toBeNull();
  });
});
