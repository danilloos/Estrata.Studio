import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * T-250.2e/g: `podeHabilitarEmpreiteira(obra)` e `obrasQuePossoGerir(obras)` espelham
 * a policy `oe_manage` de `obra_empreiteira`: admin do cliente OU obra em
 * `gestor_obra_ids()` (gestor, admin ou OWNER do projeto — migration 0118).
 * Uma regra só (SEC-5 item 4), sem comparar papel com texto.
 */
const rpcMock = vi.fn();
vi.mock("@/lib/supabase-server", () => ({ createServerClient: async () => ({ rpc: rpcMock }) }));
vi.mock("next/headers", () => ({ cookies: () => ({ get: () => undefined, set: () => {}, delete: () => {} }) }));
vi.mock("next/navigation", () => ({ redirect: vi.fn() }));

import { podeHabilitarEmpreiteira, obrasQuePossoGerir } from "../auth";

const responde = (admin: boolean, gestorDe: string[]) =>
  rpcMock.mockImplementation(async (nome: string) => ({
    data: nome === "is_tenant_admin" ? admin : gestorDe,
    error: null,
  }));

describe("podeHabilitarEmpreiteira", () => {
  beforeEach(() => vi.clearAllMocks());

  it("admin do cliente pode", async () => {
    responde(true, []);
    expect(await podeHabilitarEmpreiteira("obra-x")).toBe(true);
  });
  it("gestor (ou admin/owner de projeto) da obra pode; de outra obra não", async () => {
    responde(false, ["obra-x"]);
    expect(await podeHabilitarEmpreiteira("obra-x")).toBe(true);
    expect(await podeHabilitarEmpreiteira("obra-y")).toBe(false);
  });
  it("fiscal da usina, operador e leitor (nem admin nem gestor) não podem", async () => {
    responde(false, []);
    expect(await podeHabilitarEmpreiteira("obra-x")).toBe(false);
  });
  it("sem obra, nega", async () => {
    responde(true, ["obra-x"]);
    expect(await podeHabilitarEmpreiteira("")).toBe(false);
  });
  it("erro na RPC nega (admin ou gestor)", async () => {
    rpcMock.mockResolvedValue({ data: true, error: { message: "boom" } });
    expect(await podeHabilitarEmpreiteira("obra-x")).toBe(false);
  });
});

describe("obrasQuePossoGerir (mesma regra, para listas de obras)", () => {
  beforeEach(() => vi.clearAllMocks());
  const obras = [{ id: "o1", role: "owner" }, { id: "o2", role: "operador" }, { id: "o3", role: "gestor" }, { id: "o4", role: "admin" }];

  it("admin do cliente: todas as obras, sem depender do papel", async () => {
    responde(true, []);
    expect((await obrasQuePossoGerir(obras)).map((o) => o.id)).toEqual(["o1", "o2", "o3", "o4"]);
  });
  it("papel OWNER no projeto vale (gestor_obra_ids aceita owner); operador não", async () => {
    responde(false, ["o1", "o3"]);
    expect((await obrasQuePossoGerir(obras)).map((o) => o.id)).toEqual(["o1", "o3"]);
  });
  it("não decide pelo texto do papel: a lista vem do banco", async () => {
    responde(false, ["o2"]);
    expect((await obrasQuePossoGerir(obras)).map((o) => o.id)).toEqual(["o2"]);
  });
  it("duas RPCs no total (uma de admin, uma de conjunto), sem laço por obra", async () => {
    responde(false, ["o1"]);
    await obrasQuePossoGerir(obras);
    expect(rpcMock).toHaveBeenCalledTimes(2);
  });
  it("erro em qualquer RPC nega tudo", async () => {
    rpcMock.mockResolvedValue({ data: ["o1"], error: { message: "boom" } });
    expect(await obrasQuePossoGerir(obras)).toEqual([]);
  });
});
