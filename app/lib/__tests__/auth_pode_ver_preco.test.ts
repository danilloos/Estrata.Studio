import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * `podeVerPreco` espelha `projetos_ve_preco()` (migration 0270) e `temEmpresa` a linha do próprio usuário em
 * `usuario_empresa`. Botão, tela e action usam as duas (SEC-5 item 4). Erro ou ausência nega.
 */
const h = vi.hoisted(() => ({
  rpc: vi.fn(),
  limit: vi.fn(),
  eq: vi.fn(),
  getUser: vi.fn(),
  from: vi.fn(),
}));

vi.mock("@/lib/supabase-server", () => ({
  createServerClient: async () => ({ rpc: h.rpc, from: h.from, auth: { getUser: h.getUser } }),
}));
vi.mock("next/headers", () => ({ cookies: () => ({ get: () => undefined, set: () => {}, delete: () => {} }) }));
vi.mock("next/navigation", () => ({ redirect: vi.fn() }));

import { podeVerContratos, podeVerPreco, temEmpresa } from "../auth";

const A = "00000000-0000-0000-0000-0000000000a1";
const B = "00000000-0000-0000-0000-0000000000b2";

beforeEach(() => {
  vi.clearAllMocks();
  h.from.mockReturnValue({ select: () => ({ eq: h.eq }) });
  h.eq.mockReturnValue({ limit: h.limit });
  h.getUser.mockResolvedValue({ data: { user: { id: "u1" } } });
});

describe("podeVerPreco", () => {
  it("vale quando a concessão está no conjunto de projetos_ve_preco", async () => {
    h.rpc.mockResolvedValue({ data: [A, B], error: null });
    expect(await podeVerPreco(A)).toBe(true);
    expect(h.rpc).toHaveBeenCalledWith("projetos_ve_preco");
  });

  it("nega concessão fora do conjunto, conjunto vazio, concessão vazia e erro na RPC", async () => {
    h.rpc.mockResolvedValue({ data: [B], error: null });
    expect(await podeVerPreco(A)).toBe(false);
    h.rpc.mockResolvedValue({ data: [], error: null });
    expect(await podeVerPreco(A)).toBe(false);
    expect(await podeVerPreco("")).toBe(false);
    h.rpc.mockResolvedValue({ data: null, error: { message: "boom" } });
    expect(await podeVerPreco(A)).toBe(false);
  });
});

describe("podeVerContratos: vê preço em alguma concessão ou tem empresa ligada", () => {
  it("vale quando há concessão em projetos_ve_preco, mesmo sem empresa", async () => {
    h.rpc.mockResolvedValue({ data: [A], error: null });
    h.limit.mockResolvedValue({ data: [], error: null });
    expect(await podeVerContratos()).toBe(true);
  });

  it("vale para quem tem empresa ligada, mesmo sem preço em concessão", async () => {
    h.rpc.mockResolvedValue({ data: [], error: null });
    h.limit.mockResolvedValue({ data: [{ id: "v1" }], error: null });
    expect(await podeVerContratos()).toBe(true);
  });

  it("nega quem não tem uma coisa nem outra, e nega quando a RPC falha", async () => {
    h.rpc.mockResolvedValue({ data: [], error: null });
    h.limit.mockResolvedValue({ data: [], error: null });
    expect(await podeVerContratos()).toBe(false);
    h.rpc.mockResolvedValue({ data: null, error: { message: "boom" } });
    expect(await podeVerContratos()).toBe(false);
  });
});

describe("temEmpresa", () => {
  it("vale quando há linha do próprio usuário em usuario_empresa", async () => {
    h.limit.mockResolvedValue({ data: [{ id: "v1" }], error: null });
    expect(await temEmpresa()).toBe(true);
    expect(h.from).toHaveBeenCalledWith("usuario_empresa");
    expect(h.eq).toHaveBeenCalledWith("user_id", "u1");
  });

  it("nega sem linha, sem usuário e com erro de leitura", async () => {
    h.limit.mockResolvedValue({ data: [], error: null });
    expect(await temEmpresa()).toBe(false);
    h.limit.mockResolvedValue({ data: null, error: { message: "boom" } });
    expect(await temEmpresa()).toBe(false);
    h.getUser.mockResolvedValue({ data: { user: null } });
    expect(await temEmpresa()).toBe(false);
  });
});
