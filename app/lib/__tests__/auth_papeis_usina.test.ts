import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * T-250 fatia 1 (DECISÃO-73): `podeFiscalizarUsina` e `podeApontar` espelham
 * `pode_fiscalizar_usina` / `pode_apontar` (migration 0127). Botão e action
 * usam estas funções (SEC-5 item 4).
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

import { podeFiscalizarUsina, podeApontar, podeGerirUsina } from "../auth";

describe("podeGerirUsina (admin do cliente ou gestor da obra; espelha a RLS de usina)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    cookieValue = "obra-ativa";
  });
  // `gestor_obra_ids()` devolve as obras em que o usuário é gestor/admin/owner do projeto (mesma regra da RLS).
  const responde = (admin: boolean, gestorDe: string[]) =>
    rpcMock.mockImplementation(async (nome: string) => ({
      data: nome === "is_tenant_admin" ? admin : gestorDe,
      error: null,
    }));

  it("admin do cliente pode", async () => {
    responde(true, []);
    expect(await podeGerirUsina("obra-x")).toBe(true);
  });
  it("gestor da obra pode (conjunto gestor_obra_ids contém a obra); de outra obra não", async () => {
    responde(false, ["obra-x"]);
    expect(await podeGerirUsina("obra-x")).toBe(true);
    expect(rpcMock).toHaveBeenCalledWith("gestor_obra_ids");
    responde(false, ["outra"]);
    expect(await podeGerirUsina("obra-x")).toBe(false);
  });
  it("operador, fiscal e apontador (nem admin nem gestor) não podem", async () => {
    responde(false, []);
    expect(await podeGerirUsina("obra-x")).toBe(false);
  });
  it("sem argumento usa a obra ativa; sem obra nega sem consultar", async () => {
    responde(false, ["obra-ativa"]);
    expect(await podeGerirUsina()).toBe(true);
    rpcMock.mockClear();
    cookieValue = undefined;
    expect(await podeGerirUsina()).toBe(false);
    expect(rpcMock).not.toHaveBeenCalled();
  });
  it("erro de RPC nega", async () => {
    rpcMock.mockResolvedValue({ data: true, error: { message: "boom" } });
    expect(await podeGerirUsina("obra-x")).toBe(false);
  });
});

const CASOS = [
  ["podeFiscalizarUsina", podeFiscalizarUsina, "pode_fiscalizar_usina"],
  ["podeApontar", podeApontar, "pode_apontar"],
] as const;

describe.each(CASOS)("%s", (_nome, fn, rpc) => {
  beforeEach(() => {
    vi.clearAllMocks();
    cookieValue = "obra-ativa";
  });

  it("consulta a RPC com a obra informada", async () => {
    rpcMock.mockResolvedValue({ data: true, error: null });
    expect(await fn("obra-x")).toBe(true);
    expect(rpcMock).toHaveBeenCalledWith(rpc, { p_obra: "obra-x" });
  });

  it("sem argumento usa a obra ativa do cookie", async () => {
    rpcMock.mockResolvedValue({ data: true, error: null });
    await fn();
    expect(rpcMock).toHaveBeenCalledWith(rpc, { p_obra: "obra-ativa" });
  });

  it("banco nega: nega", async () => {
    rpcMock.mockResolvedValue({ data: false, error: null });
    expect(await fn("obra-x")).toBe(false);
  });

  it("erro da RPC nega por padrão", async () => {
    rpcMock.mockResolvedValue({ data: null, error: { message: "boom" } });
    expect(await fn("obra-x")).toBe(false);
  });

  it("sem obra ativa nem argumento nega sem consultar o banco", async () => {
    cookieValue = undefined;
    expect(await fn()).toBe(false);
    expect(rpcMock).not.toHaveBeenCalled();
  });
});
